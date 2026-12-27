/** The shop answers a new order, and the customer answers changed terms. */
import {
  customerDeadline,
  fitsUnit,
  lineTotalSantim,
  type RevisionInput,
  type SupplierOrderView,
  vatInsideSantim,
} from '@hm/shared';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { notify, shopUsers } from '../notifications/notification.service';
import { getSettings } from '../settings/settings.service';
import { changePart, moveTo, releaseGoods, requireStatus, reserveAgain } from './lifecycle';
import type { SupplierOrderDocument } from './order.models';

/** The job that ends late orders runs once a minute. Until then this closes the gap. */
function requireInTime(deps: Deps, part: SupplierOrderDocument): void {
  requireStatus(part, 'PENDING_SUPPLIER');
  if (part.respondBy <= deps.now()) throw new AppError('INVALID_STATUS');
}

const aboutOrder = (part: SupplierOrderDocument) => ({
  params: { number: part.number, supplier: part.supplierName },
  link: `order/${String(part.orderId)}`,
  sms: true,
});

export const acceptOrder = (deps: Deps, actor: Actor, id: string, version: number) =>
  changePart(deps, actor, id, version, async (part, session) => {
    requireInTime(deps, part);
    moveTo(deps, part, 'ACCEPTED', actor);
    await notify(deps, session, [part.customerId], 'orderAccepted', aboutOrder(part));
  });

export const rejectOrder = (deps: Deps, actor: Actor, id: string, version: number, reason: string) =>
  changePart(deps, actor, id, version, async (part, session) => {
    requireInTime(deps, part);
    await releaseGoods(deps, session, part, actor.userId);
    moveTo(deps, part, 'REJECTED', actor, reason);
    await notify(deps, session, [part.customerId], 'orderRejected', aboutOrder(part));
  });

/** Once per order. Items that are left out are not delivered. */
export const reviseOrder = (deps: Deps, actor: Actor, id: string, input: RevisionInput) =>
  changePart(deps, actor, id, input.version, async (part, session) => {
    if (part.revision) throw new AppError('REVISION_USED');
    requireInTime(deps, part);
    for (const [index, line] of input.items.entries()) {
      const item = part.items.find((entry) => String(entry.offerId) === line.offerId);
      if (!item) throw invalidField(`items.${index}.offerId`, 'is not part of this order');
      if (!fitsUnit(item.unit, line.qty)) throw invalidField(`items.${index}.qty`, 'does not fit the unit');
    }
    if (part.delivery.method === 'PICKUP' && input.deliveryFee > 0) {
      throw invalidField('deliveryFee', 'must be 0 when the customer collects');
    }
    const { revisionAnswerMinutes } = await getSettings(session);
    part.set('revision', {
      items: input.items.map((line) => ({
        offerId: line.offerId,
        qtyMilli: line.qty,
        unitPriceSantim: line.unitPrice,
      })),
      feeSantim: input.deliveryFee,
      reason: input.reason,
      answerBy: customerDeadline(deps.now(), revisionAnswerMinutes),
    });
    moveTo(deps, part, 'REVISED', actor, input.reason);
    await notify(deps, session, [part.customerId], 'orderRevised', aboutOrder(part));
  });

export function answerRevision(
  deps: Deps,
  actor: Actor,
  id: string,
  version: number,
  accept: boolean,
): Promise<SupplierOrderView> {
  return changePart(deps, actor, id, version, async (part, session) => {
    requireStatus(part, 'REVISED');
    const { revision } = part;
    if (!revision || revision.answerBy <= deps.now()) throw new AppError('INVALID_STATUS');
    const shop = await shopUsers(part.supplierId, part.locationId, session);
    const toShop = { params: { number: part.number }, link: `supplier-order/${part.id}` };
    await releaseGoods(deps, session, part, actor.userId);
    if (!accept) {
      moveTo(deps, part, 'CANCELLED', actor);
      await notify(deps, session, shop, 'orderCancelled', toShop);
      return;
    }
    const before = part.totals.totalSantim;
    const items = revision.items.flatMap((line) => {
      const item = part.items.find((entry) => entry.offerId.equals(line.offerId));
      if (!item) return [];
      item.qtyMilli = line.qtyMilli;
      item.unitPriceSantim = line.unitPriceSantim;
      item.lineTotalSantim = lineTotalSantim(line.unitPriceSantim, line.qtyMilli);
      return [item];
    });
    part.set('items', items);
    part.delivery.feeSantim = revision.feeSantim;
    part.delivery.isEstimate = false;
    const itemsSantim = items.reduce((sum, item) => sum + item.lineTotalSantim, 0);
    part.totals.itemsSantim = itemsSantim;
    part.totals.vatSantim = items.reduce(
      (sum, item) => sum + vatInsideSantim(item.lineTotalSantim, item.vatRateBp),
      0,
    );
    part.totals.totalSantim = itemsSantim + revision.feeSantim;
    // Who wanted to pay everything in cash still does.
    const allCash = part.payment.cashSantim === before;
    const cash = allCash ? part.totals.totalSantim : part.payment.cashSantim;
    const { cashLimit } = await getSettings(session);
    await reserveAgain(deps, session, part, cash, cashLimit, actor.userId);
    moveTo(deps, part, 'ACCEPTED', actor);
    await notify(deps, session, shop, 'revisionAccepted', toShop);
  });
}
