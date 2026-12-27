/** Every way in which an order ends without goods. */
import type { SupplierOrderView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { type AuditActor, SYSTEM, writeAudit } from '../audit/audit.model';
import { Delivery } from '../deliveries/delivery.model';
import { notify, shopUsers } from '../notifications/notification.service';
import { changePart, moveTo, releaseGoods, requireStatus, savePart } from './lifecycle';
import { SupplierOrder, type SupplierOrderDocument } from './order.models';

const toCustomer = (part: SupplierOrderDocument) => ({
  params: { number: part.number, supplier: part.supplierName },
  link: `order/${String(part.orderId)}`,
  sms: true,
});
const toShop = (part: SupplierOrderDocument) => ({
  params: { number: part.number },
  link: `supplier-order/${part.id}`,
});

async function cancelNow(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  actor: Actor | AuditActor,
  reason: string,
): Promise<void> {
  await releaseGoods(deps, session, part, actor.userId);
  part.set('cancelRequest', undefined);
  // A driver who was already assigned must not set off any more.
  await Delivery.deleteMany({ supplierOrderId: part._id, status: 'ASSIGNED' }, { session });
  moveTo(deps, part, 'CANCELLED', actor, reason);
}

export function cancelOrder(
  deps: Deps,
  actor: Actor,
  id: string,
  version: number,
  reason: string,
): Promise<SupplierOrderView> {
  const isAdmin = actor.role.role === 'admin';
  return changePart(deps, actor, id, version, async (part, session) => {
    requireStatus(part, 'PENDING_SUPPLIER', 'REVISED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERY_FAILED');
    if (part.status === 'DELIVERY_FAILED' && !isAdmin) throw new AppError('INVALID_STATUS');
    const shop = await shopUsers(part.supplierId, part.locationId, session);
    if (!isAdmin && (part.status === 'PREPARING' || part.status === 'READY')) {
      if (part.cancelRequest) throw new AppError('INVALID_STATUS');
      part.set('cancelRequest', { reason, requestedAt: deps.now() });
      await notify(deps, session, shop, 'cancelAsked', { ...toShop(part), sms: true });
      return;
    }
    await cancelNow(deps, session, part, actor, reason);
    await notify(deps, session, shop, 'orderCancelled', { ...toShop(part), sms: true });
    if (!isAdmin) return;
    await notify(deps, session, [part.customerId], 'orderCancelled', toCustomer(part));
    const target = { type: 'supplierOrder', id: part.id };
    await writeAudit(deps, actor, 'ORDER_CANCELLED', target, { after: { reason } }, session);
  });
}

/** The shop answers a customer who wants to cancel goods that are already prepared. */
export function answerCancellation(
  deps: Deps,
  actor: Actor,
  id: string,
  approve: boolean,
  reason: string,
): Promise<SupplierOrderView> {
  return changePart(deps, actor, id, null, async (part, session) => {
    requireStatus(part, 'PREPARING', 'READY');
    if (!part.cancelRequest) throw new AppError('INVALID_STATUS');
    if (approve) await cancelNow(deps, session, part, actor, part.cancelRequest.reason);
    else {
      part.set('cancelRequest', undefined);
      part.history.push({
        from: part.status,
        to: part.status,
        actorId: actor.userId,
        role: actor.role.role,
        reason,
        at: deps.now(),
      });
    }
    const notice = approve ? 'orderCancelled' : 'cancelRefused';
    await notify(deps, session, [part.customerId], notice, toCustomer(part));
  });
}

/** Job: ends orders that nobody answered in time. An answer at the same moment wins or loses as a whole. */
export async function expireOrders(deps: Deps): Promise<number> {
  const now = deps.now();
  const late = {
    $or: [
      { status: 'PENDING_SUPPLIER' as const, respondBy: { $lte: now } },
      { status: 'REVISED' as const, 'revision.answerBy': { $lte: now } },
    ],
  };
  let ended = 0;
  for (const { _id } of await SupplierOrder.find(late).select('_id').limit(500)) {
    const done = await inTransaction(async (session) => {
      const part = await SupplierOrder.findOne({ $and: [{ _id }, late] }).session(session);
      if (!part) return false;
      await releaseGoods(deps, session, part);
      moveTo(deps, part, 'EXPIRED', SYSTEM);
      await savePart(part, session);
      await notify(deps, session, [part.customerId], 'orderExpired', toCustomer(part));
      const shop = await shopUsers(part.supplierId, part.locationId, session);
      await notify(deps, session, shop, 'orderExpired', toShop(part));
      return true;
    });
    if (done) ended += 1;
  }
  return ended;
}

/** A suspended shop cannot take new orders. Those it already accepted stay open (section 13). */
export async function cancelWaitingOrders(
  deps: Deps,
  supplierId: string,
  reason: string,
  session: ClientSession,
): Promise<number> {
  const waiting = await SupplierOrder.find({
    supplierId,
    status: { $in: ['PENDING_SUPPLIER', 'REVISED'] },
  }).session(session);
  for (const part of waiting) {
    await cancelNow(deps, session, part, SYSTEM, reason);
    await savePart(part, session);
    await notify(deps, session, [part.customerId], 'orderCancelled', toCustomer(part));
  }
  return waiting.length;
}
