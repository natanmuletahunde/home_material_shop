/** What every change of a supplier order has in common (business logic, section 5). */
import { lineTotalSantim, mainStatus, type SupplierOrderStatus, type SupplierOrderView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import type { AuditActor } from '../audit/audit.model';
import { dispatchStock, type OrderLine, releaseStock, reserveStock } from '../inventory/stock.service';
import { ownSupplierId } from '../suppliers/supplier.service';
import { type CashDay, cashLeft, planCash, releaseCash } from './cash';
import { Order, SupplierOrder, type SupplierOrderDocument } from './order.models';
import { supplierOrderViews, type Viewer } from './order.view';

/** The orders this role may see at all. Every query for a supplier order starts here (SEC-01). */
export function visibleOrders(actor: Actor): Record<string, unknown> {
  switch (actor.role.role) {
    case 'customer':
      return { customerId: actor.userId };
    case 'supplier_owner':
      return { supplierId: ownSupplierId(actor) };
    case 'supplier_staff':
      return { supplierId: ownSupplierId(actor), locationId: { $in: actor.role.locationIds ?? [] } };
    case 'support':
    case 'admin':
      return {};
    default:
      throw new AppError('FORBIDDEN');
  }
}

export function viewerOf(actor: Actor): Viewer {
  if (actor.role.role === 'customer') return 'customer';
  return actor.role.role === 'admin' || actor.role.role === 'support' ? 'staff' : 'shop';
}

export async function findPart(
  actor: Actor,
  id: string,
  session: ClientSession | null = null,
): Promise<SupplierOrderDocument> {
  const part = await SupplierOrder.findOne({ $and: [{ _id: id }, visibleOrders(actor)] }).session(session);
  if (!part) throw new AppError('NOT_FOUND');
  return part;
}

export async function getSupplierOrder(deps: Deps, actor: Actor, id: string): Promise<SupplierOrderView> {
  const [view] = await supplierOrderViews(deps, [await findPart(actor, id)], viewerOf(actor));
  if (!view) throw new AppError('NOT_FOUND');
  return view;
}

export function requireStatus(part: SupplierOrderDocument, ...allowed: SupplierOrderStatus[]): void {
  if (!allowed.includes(part.status)) throw new AppError('INVALID_STATUS');
}

export function moveTo(
  deps: Deps,
  part: SupplierOrderDocument,
  to: SupplierOrderStatus,
  actor: Actor | AuditActor,
  reason?: string,
): void {
  part.history.push({
    from: part.status,
    to,
    actorId: actor.userId,
    role: actor.role.role,
    reason,
    at: deps.now(),
  });
  part.status = to;
  if (to === 'DELIVERED') part.deliveredAt = deps.now();
  if (to === 'COMPLETED') part.completedAt = deps.now();
}

/** Saves the part and recalculates the status of the whole order. */
export async function savePart(part: SupplierOrderDocument, session: ClientSession): Promise<void> {
  part.version += 1;
  await part.save({ session });
  const parts = await SupplierOrder.find({ orderId: part.orderId }).session(session);
  // Always written, so that two parts changing at the same moment repeat instead of missing each other.
  await Order.updateOne(
    { _id: part.orderId },
    { $set: { status: mainStatus(parts.map((item) => item.status)) }, $currentDate: { updatedAt: true } },
    { session },
  );
}

/**
 * Runs one change. The version is the one the person saw: when somebody else was faster, nothing
 * happens and the app shows the new state.
 */
export async function changePart(
  deps: Deps,
  actor: Actor,
  id: string,
  version: number | null,
  work: (part: SupplierOrderDocument, session: ClientSession) => Promise<void> | void,
): Promise<SupplierOrderView> {
  await inTransaction(async (session) => {
    const part = await findPart(actor, id, session);
    if (version !== null && part.version !== version) throw new AppError('VERSION_CONFLICT');
    await work(part, session);
    await savePart(part, session);
  });
  return getSupplierOrder(deps, actor, id);
}

export const cashDayOf = (part: SupplierOrderDocument): CashDay => ({
  customerId: String(part.customerId),
  supplierId: String(part.supplierId),
  day: part.payment.cashDay,
});

type Item = SupplierOrderDocument['items'][number];
export const lineOf = (part: SupplierOrderDocument, item: Item, actorId?: string): OrderLine => ({
  offerId: String(item.offerId),
  supplierOrderId: part.id,
  round: part.round,
  ...(actorId ? { actorId } : {}),
});

/** Goods and planned cash are free again. Safe to call when nothing is reserved. */
export async function releaseGoods(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  actorId?: string,
): Promise<void> {
  for (const item of part.items) await releaseStock(deps, session, lineOf(part, item, actorId));
  await releaseCash(cashDayOf(part), part.payment.cashSantim, session);
}

/**
 * Reserves the goods again after they were released or returned. The planned cash is lowered when the
 * limit for that day no longer allows it; the rest is then paid by transfer.
 */
export async function reserveAgain(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  wantedCash: number,
  cashLimit: number,
  actorId?: string,
): Promise<void> {
  part.round += 1;
  for (const item of part.items) {
    item.counted = await reserveStock(deps, session, lineOf(part, item, actorId), item.qtyMilli);
  }
  const nonCash = part.items.reduce((sum, item) => sum + (item.nonCash ? item.lineTotalSantim : 0), 0);
  const free = await cashLeft(cashDayOf(part), cashLimit, session);
  part.payment.cashSantim = Math.max(0, Math.min(wantedCash, part.totals.totalSantim - nonCash, free));
  await planCash(cashDayOf(part), part.payment.cashSantim, cashLimit, session);
}

export async function dispatchGoods(
  deps: Deps,
  session: ClientSession,
  part: SupplierOrderDocument,
  actorId?: string,
): Promise<void> {
  for (const item of part.items) await dispatchStock(deps, session, lineOf(part, item, actorId));
}

/** Enters what was counted. The amount due falls by itself when less was delivered. */
export function enterCounted(
  part: SupplierOrderDocument,
  counted: ReadonlyArray<{ offerId: string; deliveredQty: number }>,
): void {
  if (counted.length !== part.items.length) throw invalidField('items', 'must contain every item once');
  for (const item of part.items) {
    const entry = counted.find((line) => line.offerId === String(item.offerId));
    if (!entry) throw invalidField('items', 'must contain every item once');
    if (entry.deliveredQty > item.qtyMilli) throw invalidField('items', 'has more than was ordered');
    item.deliveredQtyMilli = entry.deliveredQty;
  }
  const goods = part.items.reduce(
    (sum, item) => sum + lineTotalSantim(item.unitPriceSantim, item.deliveredQtyMilli ?? 0),
    0,
  );
  if (part.items.every((item) => !item.deliveredQtyMilli)) {
    throw invalidField('items', 'nothing was delivered');
  }
  part.amountDueSantim = goods + part.delivery.feeSantim;
}

/** An order is finished when everything due is confirmed as paid and nobody still has to answer. */
export function finishIfPaid(deps: Deps, part: SupplierOrderDocument, actor: Actor | AuditActor): void {
  if (part.status !== 'DELIVERED' || part.needsCustomerConfirmation || part.disputed) return;
  if (part.paidSantim >= (part.amountDueSantim ?? Number.POSITIVE_INFINITY))
    moveTo(deps, part, 'COMPLETED', actor);
}
