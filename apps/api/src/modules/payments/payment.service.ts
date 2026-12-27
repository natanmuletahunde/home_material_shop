/** Payments on delivery. Money goes straight to the shop; the platform only records and checks it. */
import {
  addisDay,
  type Page,
  type PaymentAnswer,
  type PaymentInput,
  type PaymentStatus,
  type PaymentView,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { Delivery } from '../deliveries/delivery.model';
import { notify, shopUsers, wasNotified } from '../notifications/notification.service';
import { cashLeft } from '../orders/cash';
import { cashDayOf, findPart, finishIfPaid, savePart } from '../orders/lifecycle';
import { SupplierOrder, type SupplierOrderDocument } from '../orders/order.models';
import { amountDue } from '../orders/order.view';
import { getSettings } from '../settings/settings.service';
import { Payment, type PaymentDocument, paymentView } from './payment.models';

const PAYABLE = ['ACCEPTED', 'PREPARING', 'READY', 'IN_DELIVERY', 'DELIVERY_FAILED', 'DELIVERED'];
const LIVE = { $in: ['RECORDED', 'CONFIRMED', 'DISPUTED'] as const };

const sumOf = (payments: readonly PaymentDocument[]) =>
  payments.reduce((sum, payment) => sum + payment.amountSantim, 0);

/** The most cash that may still be accepted at the door (business logic, section 8). */
export async function cashAllowed(
  part: SupplierOrderDocument,
  session: ClientSession | null = null,
): Promise<number> {
  const { cashLimit } = await getSettings(session);
  const paid = await Payment.find({ supplierOrderId: part._id, status: LIVE }).session(session);
  const cash = sumOf(paid.filter((payment) => payment.method === 'CASH'));
  const nonCash = part.items.reduce((sum, item) => sum + (item.nonCash ? item.lineTotalSantim : 0), 0);
  const free = (await cashLeft(cashDayOf(part), cashLimit, session)) + part.payment.cashSantim - cash;
  const due = amountDue(part);
  return Math.max(0, Math.min(due - sumOf(paid), due - nonCash - cash, free));
}

/** Cash above the limit is kept and marked. Refusing it would hide what really happened. */
async function isOverCashLimit(
  part: SupplierOrderDocument,
  amount: number,
  day: string,
  session: ClientSession,
): Promise<boolean> {
  const { cashLimit } = await getSettings(session);
  const cash = await Payment.find({
    customerId: part.customerId,
    supplierId: part.supplierId,
    method: 'CASH',
    status: LIVE,
    $or: [{ day }, { supplierOrderId: part._id }],
  }).session(session);
  const today = sumOf(cash.filter((payment) => payment.day === day));
  const thisOrder = sumOf(cash.filter((payment) => payment.supplierOrderId.equals(part._id)));
  return Math.max(today, thisOrder) + amount > cashLimit;
}

/** Part of a transaction. The caller saves the order afterwards. */
export async function addPayment(
  deps: Deps,
  session: ClientSession,
  actor: Actor,
  part: SupplierOrderDocument,
  input: PaymentInput,
  clientKey: string,
): Promise<PaymentDocument> {
  if (input.method !== 'CASH' && !input.reference) throw new AppError('REFERENCE_REQUIRED');
  const owesFee = part.status === 'CANCELLED' && amountDue(part) > 0;
  if (!PAYABLE.includes(part.status) && !owesFee) throw new AppError('INVALID_STATUS');
  const earlier = await Payment.find({ supplierOrderId: part._id, status: LIVE }).session(session);
  const open = amountDue(part) - sumOf(earlier);
  if (input.amount > open) throw new AppError('OVER_AMOUNT_DUE', { details: { open: Math.max(0, open) } });

  const day = addisDay(deps.now());
  const over = input.method === 'CASH' && (await isOverCashLimit(part, input.amount, day, session));
  // The shop received the money itself, so nobody else has to confirm it.
  const byShop = actor.role.role === 'supplier_owner' || actor.role.role === 'supplier_staff';
  const recordedBy = { userId: actor.userId, role: actor.role.role, at: deps.now() };
  const [payment] = await Payment.create(
    [
      {
        supplierOrderId: part._id,
        customerId: part.customerId,
        supplierId: part.supplierId,
        method: input.method,
        amountSantim: input.amount,
        ...(input.method === 'CASH' ? {} : { reference: input.reference }),
        status: byShop ? 'CONFIRMED' : 'RECORDED',
        flags: over ? ['OVER_CASH_LIMIT'] : [],
        day,
        recordedBy,
        ...(byShop ? { confirmedBy: recordedBy } : {}),
        clientKey,
      },
    ],
    { session },
  );
  if (!payment) throw new Error('Payment was not created');
  const params = { number: part.number };
  const forCustomer = { params, link: `order/${String(part.orderId)}` };
  if (byShop) {
    part.paidSantim += input.amount;
    finishIfPaid(deps, part, actor);
    await notify(deps, session, [part.customerId], 'paymentConfirmed', forCustomer);
  } else {
    const shop = await shopUsers(part.supplierId, part.locationId, session);
    await notify(deps, session, shop, 'paymentRecorded', { params, link: `supplier-order/${part.id}` });
    if (actor.role.role === 'driver') {
      await notify(deps, session, [part.customerId], 'paymentRecorded', forCustomer);
    }
  }
  return payment;
}

export const reportUsedReference = (error: unknown): never => {
  throw isDuplicateKey(error, 'reference') ? new AppError('REFERENCE_USED') : error;
};

export async function recordPayment(
  deps: Deps,
  actor: Actor,
  supplierOrderId: string,
  key: string,
  input: PaymentInput,
): Promise<PaymentView> {
  const isDriver = actor.role.role === 'driver';
  if (isDriver) {
    const mine = { supplierOrderId, driverId: actor.userId, supplierId: actor.role.supplierId };
    if (!(await Delivery.exists(mine))) throw new AppError('NOT_FOUND');
  } else await findPart(actor, supplierOrderId);

  const same = async () => {
    const earlier = await Payment.findOne({ supplierOrderId, clientKey: key });
    if (!earlier) return null;
    const { payment } = paymentView(earlier);
    if (payment.amount !== input.amount || payment.method !== input.method) {
      throw new AppError('IDEMPOTENCY_MISMATCH');
    }
    return paymentView(earlier);
  };
  const done = await same();
  if (done) return done;
  return inTransaction(async (session) => {
    const part = await SupplierOrder.findById(supplierOrderId).session(session);
    if (!part) throw new AppError('NOT_FOUND');
    const payment = await addPayment(deps, session, actor, part, input, key);
    await savePart(part, session);
    return paymentView(payment);
  }).catch(async (error: unknown) => {
    // The same request arrived twice at the same moment.
    if (isDuplicateKey(error, 'clientKey')) {
      const first = await same();
      if (first) return first;
    }
    return reportUsedReference(error);
  });
}

export async function listOrderPayments(actor: Actor, supplierOrderId: string): Promise<PaymentView[]> {
  await findPart(actor, supplierOrderId);
  return (await Payment.find({ supplierOrderId }).sort({ _id: 1 })).map(paymentView);
}

async function settle(
  deps: Deps,
  session: ClientSession,
  actor: Actor,
  payment: PaymentDocument,
  part: SupplierOrderDocument,
  status: 'CONFIRMED' | 'DISPUTED' | 'VOID',
  note: string | undefined,
): Promise<void> {
  payment.status = status;
  payment.set('confirmedBy', { userId: actor.userId, role: actor.role.role, at: deps.now() });
  if (note) payment.note = note;
  await payment.save({ session });
  if (status === 'CONFIRMED') {
    part.paidSantim += payment.amountSantim;
    finishIfPaid(deps, part, actor);
  }
  await savePart(part, session);
  if (status === 'VOID') return;
  await notify(
    deps,
    session,
    [part.customerId],
    status === 'CONFIRMED' ? 'paymentConfirmed' : 'paymentDisputed',
    { params: { number: part.number }, link: `order/${String(part.orderId)}` },
  );
}

/** The shop says whether the money arrived. */
export async function confirmPayment(
  deps: Deps,
  actor: Actor,
  paymentId: string,
  { received, note }: PaymentAnswer,
): Promise<PaymentView> {
  return inTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment) throw new AppError('NOT_FOUND');
    const part = await findPart(actor, String(payment.supplierOrderId), session);
    if (payment.status !== 'RECORDED') throw new AppError('INVALID_STATUS');
    await settle(deps, session, actor, payment, part, received ? 'CONFIRMED' : 'DISPUTED', note);
    return paymentView(payment);
  });
}

export async function decidePayment(
  deps: Deps,
  actor: Actor,
  paymentId: string,
  { decision, reason }: { decision: 'CONFIRM' | 'VOID'; reason: string },
): Promise<PaymentView> {
  return inTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    const part = payment && (await SupplierOrder.findById(payment.supplierOrderId).session(session));
    if (!payment || !part) throw new AppError('NOT_FOUND');
    if (payment.status !== 'RECORDED' && payment.status !== 'DISPUTED') throw new AppError('INVALID_STATUS');
    const before = { status: payment.status };
    const status = decision === 'CONFIRM' ? 'CONFIRMED' : 'VOID';
    await settle(deps, session, actor, payment, part, status, reason);
    const target = { type: 'payment', id: paymentId };
    await writeAudit(deps, actor, 'PAYMENT_DECIDED', target, { before, after: { status, reason } }, session);
    return paymentView(payment);
  });
}

export async function adminListPayments(query: {
  status?: PaymentStatus;
  flag?: 'OVER_CASH_LIMIT';
  cursor?: string;
  limit: number;
}): Promise<Page<PaymentView>> {
  const payments = await Payment.find({
    ...(query.status ? { status: query.status } : {}),
    ...(query.flag ? { flags: query.flag } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  return toPage(payments, query.limit, paymentView);
}

/** Job: reminds shops of payments they have not confirmed. Each reminder is sent once. */
export async function remindPayments(deps: Deps): Promise<number> {
  const { paymentReminderHours } = await getSettings();
  const limit = new Date(deps.now().getTime() - paymentReminderHours * 3_600_000);
  let sent = 0;
  for (const payment of await Payment.find({ status: 'RECORDED', 'recordedBy.at': { $lt: limit } }).limit(
    500,
  )) {
    const onceKey = `payment:${payment.id}`;
    const done = await inTransaction(async (session) => {
      const part = await SupplierOrder.findById(payment.supplierOrderId).session(session);
      if (!part || (await wasNotified(onceKey, session))) return false;
      const shop = await shopUsers(part.supplierId, part.locationId, session);
      const params = { number: part.number };
      await notify(deps, session, shop, 'paymentReminder', {
        params,
        link: `supplier-order/${part.id}`,
        onceKey,
      });
      return true;
    });
    if (done) sent += 1;
  }
  return sent;
}
