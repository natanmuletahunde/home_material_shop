/** The shop holds the money, so the shop pays it back. The platform decides, records and follows up. */
import type { Page, PaymentAnswer, RefundInput, RefundStatus, RefundView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { notify } from '../notifications/notification.service';
import { SupplierOrder, type SupplierOrderDocument } from '../orders/order.models';
import { getSettings } from '../settings/settings.service';
import { Supplier } from '../suppliers/supplier.models';
import { ownSupplierId } from '../suppliers/supplier.service';
import { checkUpload, LINK_MS, markUploadUsed } from '../uploads/upload.service';
import { Payment, type PaymentDocument, Refund, type RefundDocument } from './payment.models';
import { reportUsedReference } from './payment.service';

const DAY = 86_400_000;

async function refundView(deps: Deps, refund: RefundDocument): Promise<RefundView> {
  const { proof } = refund;
  const until = new Date(deps.now().getTime() + LINK_MS);
  return {
    id: refund.id,
    refund: {
      paymentId: String(refund.paymentId),
      amount: refund.amountSantim,
      reason: refund.reason,
      ...(refund.complaintId ? { complaintId: String(refund.complaintId) } : {}),
    },
    status: refund.status,
    supplierOrderId: String(refund.supplierOrderId),
    orderNumber: refund.orderNumber,
    ...(refund.reference ? { reference: refund.reference } : {}),
    ...(proof
      ? { proofUrl: await deps.storage.downloadLink(proof.storageKey, proof.contentType, until) }
      : {}),
    ...(refund.dueAt ? { dueAt: refund.dueAt.toISOString() } : {}),
  };
}

const open = (payment: PaymentDocument) => payment.amountSantim - payment.refundedSantim;

/** Raises the refunded total in one conditional update, so refunds can never exceed the payment. */
async function claimRefund(payment: PaymentDocument, amount: number, session: ClientSession): Promise<void> {
  const claimed = await Payment.updateOne(
    {
      _id: payment._id,
      status: 'CONFIRMED',
      $expr: { $lte: [{ $add: ['$refundedSantim', amount] }, '$amountSantim'] },
    },
    { $inc: { refundedSantim: amount } },
    { session },
  );
  if (claimed.modifiedCount !== 1) {
    throw new AppError('REFUND_TOO_LARGE', { details: { open: Math.max(0, open(payment)) } });
  }
}

async function tellApproved(
  deps: Deps,
  session: ClientSession,
  refund: Pick<RefundDocument, 'customerId' | 'supplierId' | 'orderNumber'>,
): Promise<void> {
  const supplier = await Supplier.findById(refund.supplierId).session(session);
  const params = { number: refund.orderNumber };
  const link = 'refunds';
  await notify(deps, session, [supplier?.ownerUserId], 'refundDue', { params, link, sms: true });
  await notify(deps, session, [refund.customerId], 'refundApproved', { params, link });
}

/** For complaint decisions, which already are the approval. */
export async function createApprovedRefund(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  input: { paymentId: string; amount?: number | undefined; reason: string; complaintId: string },
): Promise<void> {
  const payment = await Payment.findOne({
    _id: input.paymentId,
    supplierOrderId: part._id,
    status: 'CONFIRMED',
  }).session(session);
  if (!payment) throw invalidField('refundPaymentId', 'is not a confirmed payment of this order');
  const amount = input.amount ?? open(payment);
  if (amount <= 0) throw new AppError('REFUND_TOO_LARGE', { details: { open: 0 } });
  await claimRefund(payment, amount, session);
  const { refundDays } = await getSettings(session);
  const refund = {
    paymentId: payment._id,
    supplierOrderId: part._id,
    orderNumber: part.number,
    customerId: part.customerId,
    supplierId: part.supplierId,
    complaintId: input.complaintId,
    amountSantim: amount,
    reason: input.reason,
    status: 'APPROVED' as const,
    dueAt: new Date(deps.now().getTime() + refundDays * DAY),
  };
  await Refund.create([refund], { session });
  await tellApproved(deps, session, refund as never);
}

export async function createRefund(
  deps: Deps,
  actor: Actor,
  key: string,
  input: RefundInput,
): Promise<RefundView> {
  const clientKey = `${actor.userId}:${key}`;
  const earlier = await Refund.findOne({ clientKey });
  if (earlier) return refundView(deps, earlier);
  const refund = await inTransaction(async (session) => {
    const payment = await Payment.findById(input.paymentId).session(session);
    const part = payment && (await SupplierOrder.findById(payment.supplierOrderId).session(session));
    if (!payment || !part) throw invalidField('paymentId', 'is unknown');
    if (payment.status !== 'CONFIRMED') throw new AppError('INVALID_STATUS');
    if (input.amount > open(payment)) {
      throw new AppError('REFUND_TOO_LARGE', { details: { open: open(payment) } });
    }
    const [created] = await Refund.create(
      [
        {
          paymentId: payment._id,
          supplierOrderId: part._id,
          orderNumber: part.number,
          customerId: part.customerId,
          supplierId: part.supplierId,
          complaintId: input.complaintId,
          amountSantim: input.amount,
          reason: input.reason,
          status: 'REQUESTED',
          clientKey,
        },
      ],
      { session },
    );
    if (!created) throw new Error('Refund was not created');
    const target = { type: 'refund', id: created.id };
    await writeAudit(deps, actor, 'REFUND_REQUESTED', target, { after: input }, session);
    return created;
  }).catch(async (error: unknown) => {
    const first = isDuplicateKey(error, 'clientKey') && (await Refund.findOne({ clientKey }));
    if (first) return first;
    throw error;
  });
  return refundView(deps, refund);
}

export async function decideRefund(
  deps: Deps,
  actor: Actor,
  refundId: string,
  { approve, reason }: { approve: boolean; reason: string },
): Promise<RefundView> {
  const refund = await inTransaction(async (session) => {
    const found = await Refund.findById(refundId).session(session);
    const payment = found && (await Payment.findById(found.paymentId).session(session));
    if (!found || !payment) throw new AppError('NOT_FOUND');
    if (found.status !== 'REQUESTED') throw new AppError('INVALID_STATUS');
    found.status = approve ? 'APPROVED' : 'DECLINED';
    if (approve) {
      await claimRefund(payment, found.amountSantim, session);
      const { refundDays } = await getSettings(session);
      found.dueAt = new Date(deps.now().getTime() + refundDays * DAY);
      await tellApproved(deps, session, found);
    }
    await found.save({ session });
    const target = { type: 'refund', id: refundId };
    await writeAudit(deps, actor, 'REFUND_DECIDED', target, { after: { approve, reason } }, session);
    return found;
  });
  return refundView(deps, refund);
}

export async function proveRefund(
  deps: Deps,
  actor: Actor,
  refundId: string,
  { reference, uploadId }: { reference: string; uploadId?: string | undefined },
): Promise<RefundView> {
  const mine = { _id: refundId, supplierId: ownSupplierId(actor) };
  const seen = await Refund.findOne(mine);
  if (!seen) throw new AppError('NOT_FOUND');
  if (seen.status !== 'APPROVED') throw new AppError('INVALID_STATUS');
  const proof = uploadId ? await checkUpload(deps, actor, uploadId, 'REFUND') : undefined;
  const refund = await inTransaction(async (session) => {
    const found = await Refund.findOne(mine).session(session);
    if (found?.status !== 'APPROVED') throw new AppError('INVALID_STATUS');
    if (uploadId) await markUploadUsed(deps, uploadId, session);
    found.set({ status: 'PAID', reference, proof, paidAt: deps.now() });
    await found.save({ session });
    const params = { number: found.orderNumber };
    await notify(deps, session, [found.customerId], 'refundPaid', { params, link: 'refunds', sms: true });
    return found;
  }).catch(reportUsedReference);
  return refundView(deps, refund);
}

/** When the customer did not get the money, the shop has to pay again. The first deadline still counts. */
export async function confirmRefund(
  deps: Deps,
  actor: Actor,
  refundId: string,
  { received, note }: PaymentAnswer,
): Promise<RefundView> {
  const refund = await inTransaction(async (session) => {
    const found = await Refund.findOne({ _id: refundId, customerId: actor.userId }).session(session);
    if (!found) throw new AppError('NOT_FOUND');
    if (found.status !== 'PAID') throw new AppError('INVALID_STATUS');
    const before = { reference: found.reference };
    if (received) found.status = 'CONFIRMED';
    else {
      found.set({ status: 'APPROVED', reference: undefined, proof: undefined, paidAt: undefined });
      const supplier = await Supplier.findById(found.supplierId).session(session);
      const params = { number: found.orderNumber };
      await notify(deps, session, [supplier?.ownerUserId], 'refundDue', {
        params,
        link: 'refunds',
        sms: true,
      });
    }
    await found.save({ session });
    const target = { type: 'refund', id: refundId };
    await writeAudit(deps, actor, 'REFUND_ANSWERED', target, { before, after: { received, note } }, session);
    return found;
  });
  return refundView(deps, refund);
}

export async function listRefunds(
  deps: Deps,
  filter: Record<string, unknown>,
  query: { status?: RefundStatus; cursor?: string; limit: number },
): Promise<Page<RefundView>> {
  const refunds = await Refund.find({
    ...filter,
    ...(query.status ? { status: query.status } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(refunds, query.limit, (refund) => refund);
  return { ...page, items: await Promise.all(page.items.map((refund) => refundView(deps, refund))) };
}

/** Job: a refund nobody objected to counts as received. */
export async function closeRefunds(deps: Deps): Promise<number> {
  const { refundConfirmDays } = await getSettings();
  const limit = new Date(deps.now().getTime() - refundConfirmDays * DAY);
  const closed = await Refund.updateMany(
    { status: 'PAID', paidAt: { $lt: limit } },
    { $set: { status: 'CONFIRMED' } },
  );
  return closed.modifiedCount;
}
