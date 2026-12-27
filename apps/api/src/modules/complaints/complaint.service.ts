/** Complaints from the first message to the decision (business logic, section 12). */
import type {
  ComplaintDecision,
  ComplaintInput,
  ComplaintStatus,
  ComplaintType,
  ComplaintView,
  Page,
  Settings,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { notify, shopUsers } from '../notifications/notification.service';
import { finishIfPaid, savePart, visibleOrders } from '../orders/lifecycle';
import { SupplierOrder, type SupplierOrderDocument } from '../orders/order.models';
import { createApprovedRefund } from '../payments/refund.service';
import { getSettings } from '../settings/settings.service';
import { suspendSupplier } from '../suppliers/suspension.service';
import { checkUpload, LINK_MS, markUploadUsed, type StoredFile } from '../uploads/upload.service';
import { Complaint, type ComplaintDocument } from './complaint.model';

const HOUR = 3_600_000;

async function complaintView(deps: Deps, complaint: ComplaintDocument): Promise<ComplaintView> {
  const until = new Date(deps.now().getTime() + LINK_MS);
  const messages = await Promise.all(
    complaint.messages.map(async ({ role, text, at, photos }) => ({
      role,
      text,
      at: at.toISOString(),
      ...(photos.length > 0
        ? {
            photoUrls: await Promise.all(
              photos.map((file) => deps.storage.downloadLink(file.storageKey, file.contentType, until)),
            ),
          }
        : {}),
    })),
  );
  const { decision } = complaint;
  return {
    id: complaint.id,
    complaint: {
      supplierOrderId: String(complaint.supplierOrderId),
      type: complaint.type,
      text: complaint.messages[0]?.text ?? '-----',
    },
    status: complaint.status,
    messages,
    orderNumber: complaint.orderNumber,
    supplierName: complaint.supplierName,
    createdAt: complaint.createdAt.toISOString(),
    ...(complaint.status === 'AWAITING_SUPPLIER' ? { answerBy: complaint.answerBy.toISOString() } : {}),
    ...(decision ? { decision: decision.outcome, outcome: decision.reason } : {}),
  };
}

/** Part of a transaction. The caller saves the order afterwards. */
export async function openComplaint(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  { type, text, photos }: { type: ComplaintType; text: string; photos: StoredFile[] },
): Promise<ComplaintDocument> {
  if (await Complaint.exists({ supplierOrderId: part._id, status: { $ne: 'RESOLVED' } }).session(session)) {
    throw new AppError('INVALID_STATUS');
  }
  const { complaintAnswerHours } = await getSettings(session);
  const [complaint] = await Complaint.create(
    [
      {
        supplierOrderId: part._id,
        orderNumber: part.number,
        customerId: part.customerId,
        supplierId: part.supplierId,
        supplierName: part.supplierName,
        locationId: part.locationId,
        type,
        status: 'AWAITING_SUPPLIER',
        messages: [{ userId: part.customerId, role: 'customer', text, photos, at: deps.now() }],
        answerBy: new Date(deps.now().getTime() + complaintAnswerHours * HOUR),
      },
    ],
    { session },
  );
  if (!complaint) throw new Error('Complaint was not created');
  part.disputed = true;
  const shop = await shopUsers(part.supplierId, part.locationId, session);
  const params = { number: part.number };
  await notify(deps, session, shop, 'complaintNew', { params, link: `complaint/${complaint.id}`, sms: true });
  return complaint;
}

/** Null when this complaint is still in time. */
function whyTooLate(
  deps: Deps,
  part: SupplierOrderDocument,
  type: ComplaintType,
  settings: Settings,
): 'INVALID_STATUS' | 'WINDOW_CLOSED' | null {
  if (type === 'NOT_DELIVERED') return part.status === 'PENDING_SUPPLIER' ? 'INVALID_STATUS' : null;
  if (!part.deliveredAt) {
    const started = !['PENDING_SUPPLIER', 'REVISED', 'REJECTED', 'EXPIRED'].includes(part.status);
    return started && (type === 'PAYMENT' || type === 'OTHER') ? null : 'INVALID_STATUS';
  }
  const visible = type === 'SHORTAGE' || type === 'DAMAGE';
  const hours = visible ? settings.visibleDamageHours : settings.otherComplaintDays * 24;
  return deps.now().getTime() > part.deliveredAt.getTime() + hours * HOUR ? 'WINDOW_CLOSED' : null;
}

const checkPhotos = (deps: Deps, actor: Actor, ids: readonly string[]) =>
  Promise.all(ids.map((uploadId) => checkUpload(deps, actor, uploadId, 'COMPLAINT')));

export async function createComplaint(
  deps: Deps,
  actor: Actor,
  input: ComplaintInput,
): Promise<ComplaintView> {
  const uploadIds = [...new Set(input.photoUploadIds ?? [])];
  const photos = await checkPhotos(deps, actor, uploadIds);
  const complaint = await inTransaction(async (session) => {
    const part = await SupplierOrder.findOne({
      _id: input.supplierOrderId,
      customerId: actor.userId,
    }).session(session);
    if (!part) throw invalidField('supplierOrderId', 'is not one of your orders');
    const problem = whyTooLate(deps, part, input.type, await getSettings(session));
    if (problem) throw new AppError(problem);
    for (const uploadId of uploadIds) await markUploadUsed(deps, uploadId, session);
    const created = await openComplaint(deps, session, part, { type: input.type, text: input.text, photos });
    await savePart(part, session);
    return created;
  });
  return complaintView(deps, complaint);
}

/** Complaints follow the same rules as orders: everyone sees those of the orders they may see. */
async function findComplaint(
  actor: Actor,
  id: string,
  session: ClientSession | null = null,
): Promise<ComplaintDocument> {
  const complaint = await Complaint.findOne({ $and: [{ _id: id }, visibleOrders(actor)] }).session(session);
  if (!complaint) throw new AppError('NOT_FOUND');
  return complaint;
}

export const getComplaint = async (deps: Deps, actor: Actor, id: string) =>
  complaintView(deps, await findComplaint(actor, id));

export async function listComplaints(
  deps: Deps,
  actor: Actor,
  query: { status?: ComplaintStatus; cursor?: string; limit: number },
): Promise<Page<ComplaintView>> {
  const complaints = await Complaint.find({
    $and: [visibleOrders(actor)],
    ...(query.status ? { status: query.status } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(complaints, query.limit, (complaint) => complaint);
  return { ...page, items: await Promise.all(page.items.map((item) => complaintView(deps, item))) };
}

/** Tells everyone involved except the person who acted. */
async function tellUpdate(
  deps: Deps,
  session: ClientSession,
  complaint: ComplaintDocument,
  actor: Actor,
): Promise<void> {
  const options = { params: { number: complaint.orderNumber }, link: `complaint/${complaint.id}` };
  const shop = await shopUsers(complaint.supplierId, complaint.locationId, session);
  const isShop = actor.role.role.startsWith('supplier');
  if (!isShop) await notify(deps, session, shop, 'complaintUpdate', { ...options, sms: true });
  if (actor.role.role !== 'customer') {
    await notify(deps, session, [complaint.customerId], 'complaintUpdate', options);
  }
}

export async function addComplaintMessage(
  deps: Deps,
  actor: Actor,
  id: string,
  input: { text: string; photoUploadIds?: string[] | undefined },
): Promise<ComplaintView> {
  await findComplaint(actor, id);
  const uploadIds = [...new Set(input.photoUploadIds ?? [])];
  const photos = await checkPhotos(deps, actor, uploadIds);
  const complaint = await inTransaction(async (session) => {
    const found = await findComplaint(actor, id, session);
    if (found.status === 'RESOLVED') throw new AppError('INVALID_STATUS');
    for (const uploadId of uploadIds) await markUploadUsed(deps, uploadId, session);
    const { role } = actor.role;
    found.messages.push({ userId: actor.userId, role, text: input.text, photos, at: deps.now() } as never);
    if (role.startsWith('supplier') && found.status === 'AWAITING_SUPPLIER') found.status = 'UNDER_REVIEW';
    await found.save({ session });
    await tellUpdate(deps, session, found, actor);
    return found;
  });
  return complaintView(deps, complaint);
}

export async function decideComplaint(
  deps: Deps,
  actor: Actor,
  id: string,
  input: ComplaintDecision,
): Promise<ComplaintView> {
  const { outcome, reason } = input;
  const complaint = await inTransaction(async (session) => {
    const found = await findComplaint(actor, id, session);
    if (found.status === 'RESOLVED') throw new AppError('INVALID_STATUS');
    found.status = 'RESOLVED';
    found.set('decision', { outcome, reason, adminId: actor.userId, at: deps.now() });
    await found.save({ session });

    const part = await SupplierOrder.findById(found.supplierOrderId).session(session);
    if (!part) throw new Error('Order was not found');
    part.disputed = false;
    finishIfPaid(deps, part, actor);
    await savePart(part, session);
    if (outcome.endsWith('REFUND') && input.refundPaymentId) {
      await createApprovedRefund(deps, session, part, {
        paymentId: input.refundPaymentId,
        amount: outcome === 'FULL_REFUND' ? undefined : input.refundAmount,
        reason,
        complaintId: id,
      });
    }
    if (outcome === 'WARNING') {
      const shop = await shopUsers(found.supplierId, found.locationId, session);
      const options = { params: { number: found.orderNumber }, link: `complaint/${id}`, sms: true };
      await notify(deps, session, shop, 'warning', options);
    }
    if (outcome === 'SUSPENSION')
      await suspendSupplier(deps, actor, String(found.supplierId), reason, session);
    await tellUpdate(deps, session, found, actor);
    const target = { type: 'complaint', id };
    await writeAudit(deps, actor, 'COMPLAINT_DECIDED', target, { after: input }, session);
    return found;
  });
  return complaintView(deps, complaint);
}

/** Job: without an answer of the shop, the administrators decide with what they have. */
export async function escalateComplaints(deps: Deps): Promise<number> {
  const moved = await Complaint.updateMany(
    { status: 'AWAITING_SUPPLIER', answerBy: { $lt: deps.now() } },
    { $set: { status: 'UNDER_REVIEW' } },
  );
  return moved.modifiedCount;
}
