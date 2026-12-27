import type {
  AssistedOrderInput,
  DashboardView,
  GroupChoice,
  OrderView,
  Page,
  QuoteView,
  Role,
  StaffCreated,
  UserView,
} from '@hm/shared';
import { randomToken } from '../../platform/crypto';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, escapeRegex, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { checkCode, sendCode } from '../auth/otp.service';
import { endAllSessions } from '../auth/session.service';
import { createStaffAccount } from '../auth/staff.service';
import { Product } from '../catalogue/catalogue.models';
import { placeOrder } from '../checkout/checkout.service';
import { buildQuote, findDistances, type QuoteInput } from '../checkout/quote';
import { Complaint } from '../complaints/complaint.model';
import { Offer } from '../offers/offer.models';
import { Order, SupplierOrder } from '../orders/order.models';
import { orderView } from '../orders/order.view';
import { overdueRefunds, Payment, Refund } from '../payments/payment.models';
import { getSettings } from '../settings/settings.service';
import { Supplier } from '../suppliers/supplier.models';
import { User, type UserDocument, userView } from '../users/user.model';

export async function listUsers(query: {
  q?: string;
  role?: Role;
  cursor?: string;
  limit: number;
}): Promise<Page<UserView>> {
  const text = query.q && { $regex: escapeRegex(query.q.trim()), $options: 'i' };
  const users = await User.find({
    status: { $ne: 'DELETED' },
    ...(text ? { $or: [{ phone: text }, { name: text }] } : {}),
    ...(query.role ? { 'roles.role': query.role } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  return toPage(users, query.limit, userView);
}

export async function updateUser(
  deps: Deps,
  actor: Actor,
  userId: string,
  { status, reason }: { status: 'ACTIVE' | 'BLOCKED'; reason: string },
): Promise<UserView> {
  // Otherwise the last administrator could lock everybody out.
  if (userId === actor.userId) throw invalidField('status', 'cannot be changed for your own account');
  const user = await inTransaction(async (session) => {
    const found = await User.findOne({ _id: userId, status: { $ne: 'DELETED' } }).session(session);
    if (!found) throw new AppError('NOT_FOUND');
    const before = { status: found.status };
    found.status = status;
    await found.save({ session });
    const target = { type: 'user', id: userId };
    await writeAudit(deps, actor, 'USER_STATUS', target, { before, after: { status, reason } }, session);
    return found;
  });
  if (status === 'BLOCKED') await endAllSessions(deps, userId);
  return userView(user);
}

/** The password and the key for the authenticator app are shown once and never stored in readable form. */
export async function createStaff(
  deps: Deps,
  actor: Actor,
  input: { phone: string; name: string; role: 'admin' | 'support' },
): Promise<StaffCreated> {
  if (await User.exists({ phone: input.phone })) throw new AppError('ALREADY_EXISTS');
  const password = randomToken().slice(0, 20);
  const { userId, otpauthUrl } = await createStaffAccount(deps.config, { ...input, password });
  await writeAudit(
    deps,
    actor,
    'STAFF_CREATED',
    { type: 'user', id: userId },
    { after: { role: input.role } },
  );
  const user = await User.findById(userId);
  if (!user) throw new Error('Account was not found');
  return { user: userView(user), password, otpauthUrl };
}

/** What waits for somebody right now. */
export async function dashboard(deps: Deps): Promise<DashboardView> {
  const now = deps.now();
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  const { paymentEscalationHours } = await getSettings();
  const shops = await Supplier.find({ status: 'APPROVED' }).distinct('_id');
  const [
    lateResponses,
    suppliers,
    products,
    openComplaints,
    unconfirmedPayments,
    refunds,
    stalePrices,
    failedDeliveries,
  ] = await Promise.all([
    SupplierOrder.countDocuments({ status: 'EXPIRED', updatedAt: { $gt: hoursAgo(24) } }),
    Supplier.countDocuments({ status: { $in: ['SUBMITTED', 'UNDER_REVIEW'] } }),
    Product.countDocuments({ status: 'PROPOSED' }),
    Complaint.countDocuments({ status: { $ne: 'RESOLVED' } }),
    Payment.countDocuments({
      $or: [
        { status: 'DISPUTED' },
        { status: 'RECORDED', 'recordedBy.at': { $lt: hoursAgo(paymentEscalationHours) } },
      ],
    }),
    Refund.countDocuments(overdueRefunds(now)),
    Offer.countDocuments({ supplierId: { $in: shops }, active: true, priceValidUntil: { $lte: now } }),
    SupplierOrder.countDocuments({ status: 'DELIVERY_FAILED' }),
  ]);
  return {
    lateResponses,
    waitingApprovals: suppliers + products,
    openComplaints,
    unconfirmedPayments,
    overdueRefunds: refunds,
    stalePrices,
    failedDeliveries,
  };
}

// ---- orders by phone: a support agent types what the caller wants (FR-ORD-12)

const isStaff = (user: UserDocument) => user.roles.some(({ role }) => role === 'admin' || role === 'support');

export async function startAssistedOrder(deps: Deps, actor: Actor, phone: string): Promise<void> {
  const customer = await User.findOne({ phone });
  await sendCode(deps, phone, 'ASSISTED_ORDER', customer?.language ?? 'am');
  await writeAudit(deps, actor, 'ASSISTED_ORDER_STARTED', { type: 'user', id: customer?.id ?? 'new' });
}

const wantedFrom = (items: AssistedOrderInput['items']) =>
  items.map(({ offerId, qty }) => ({ itemId: offerId, offerId, qty }));

export async function quoteAssistedOrder(
  deps: Deps,
  { address, items, groups }: Pick<AssistedOrderInput, 'address' | 'items'> & { groups: GroupChoice[] },
): Promise<QuoteView> {
  const input: QuoteInput = { wanted: wantedFrom(items), address, groups };
  return (await buildQuote(deps, input, await findDistances(deps, input))).view;
}

/** The code proves that the caller owns the number and agrees to the order. */
export async function placeAssistedOrder(
  deps: Deps,
  actor: Actor,
  key: string,
  input: AssistedOrderInput,
): Promise<OrderView> {
  const { phone, code, name, address, items, groups, quoteHash } = input;
  let customer = await User.findOne({ phone });
  const done = customer && (await Order.findOne({ customerId: customer._id, checkoutKey: key }));
  if (done) return orderView(deps, done, 'staff');

  const useUp = await checkCode(deps, phone, 'ASSISTED_ORDER', code);
  if (customer?.status === 'BLOCKED') throw new AppError('ACCOUNT_BLOCKED');
  if (customer && isStaff(customer)) throw invalidField('phone', 'belongs to a staff account');
  if (!customer) {
    if (!name) throw new AppError('REGISTRATION_REQUIRED');
    customer = await User.create({ phone, name, language: 'am', roles: [{ role: 'customer' }] });
    await writeAudit(deps, actor, 'CUSTOMER_CREATED_BY_PHONE', { type: 'user', id: customer.id });
  }
  const order = await placeOrder(deps, actor, {
    customerId: customer.id,
    wanted: wantedFrom(items),
    address,
    groups,
    key,
    quoteHash,
    placedBy: actor.userId,
  });
  await useUp();
  await writeAudit(deps, actor, 'ASSISTED_ORDER', { type: 'order', id: order.id });
  return order;
}
