/** From the accepted order to goods that are ready, collected or returned. */
import {
  addisDay,
  type CountedItem,
  isWindowAllowed,
  type ReturnInput,
  type SupplierOrderView,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { countUse, type Limit } from '../../platform/rate-limit';
import { latestDelivery } from '../deliveries/delivery.model';
import { returnStock } from '../inventory/stock.service';
import { notify } from '../notifications/notification.service';
import { getSettings } from '../settings/settings.service';
import { locationView, SupplierLocation } from '../suppliers/supplier.models';
import { releaseCash } from './cash';
import { codeKey, isOrderCode } from './code';
import {
  cashDayOf,
  changePart,
  dispatchGoods,
  enterCounted,
  findPart,
  lineOf,
  moveTo,
  requireStatus,
  reserveAgain,
} from './lifecycle';
import type { SupplierOrderDocument } from './order.models';

const PICKUP_CODES: Limit = { name: 'pickup-code', max: 5, windowSeconds: 3600 };

export const startPreparing = (deps: Deps, actor: Actor, id: string, version: number) =>
  changePart(deps, actor, id, version, (part) => {
    requireStatus(part, 'ACCEPTED');
    moveTo(deps, part, 'PREPARING', actor);
  });

export const markReady = (deps: Deps, actor: Actor, id: string, version: number) =>
  changePart(deps, actor, id, version, async (part, session) => {
    requireStatus(part, 'PREPARING');
    moveTo(deps, part, 'READY', actor);
    if (part.delivery.method !== 'PICKUP') return;
    await notify(deps, session, [part.customerId], 'readyForPickup', {
      params: { number: part.number },
      link: `order/${String(part.orderId)}`,
      sms: true,
      codeFor: codeKey(part.id, part.round),
    });
  });

export async function completePickup(
  deps: Deps,
  actor: Actor,
  id: string,
  { version, code, items }: { version: number; code: string; items: CountedItem[] },
): Promise<SupplierOrderView> {
  const seen = await findPart(actor, id);
  if (seen.version !== version) throw new AppError('VERSION_CONFLICT');
  requireStatus(seen, 'READY');
  if (seen.delivery.method !== 'PICKUP') throw new AppError('INVALID_STATUS');
  // Counted before the code is compared and outside the change, so that wrong guesses stay counted.
  await countUse(PICKUP_CODES, id, deps.now().getTime());
  if (!isOrderCode(deps, codeKey(id, seen.round), code)) throw new AppError('CODE_INVALID');

  return changePart(deps, actor, id, version, async (part, session) => {
    requireStatus(part, 'READY');
    enterCounted(part, items);
    await dispatchGoods(deps, session, part, actor.userId);
    // What the customer did not take never left the shop.
    for (const item of part.items) {
      const left = item.qtyMilli - (item.deliveredQtyMilli ?? 0);
      if (item.counted && left > 0) await returnStock(deps, session, lineOf(part, item, actor.userId), left);
    }
    moveTo(deps, part, 'DELIVERED', actor);
    await notify(deps, session, [part.customerId], 'delivered', {
      params: { number: part.number },
      link: `order/${String(part.orderId)}`,
    });
  });
}

async function newWindow(
  deps: Deps,
  part: SupplierOrderDocument,
  { windowStart, windowEnd }: ReturnInput,
  session: ClientSession,
) {
  const branch = await SupplierLocation.findById(part.locationId).session(session);
  if (!branch || !windowStart || !windowEnd) throw invalidField('windowStart', 'is needed');
  const window = { start: new Date(windowStart), end: new Date(windowEnd) };
  if (!isWindowAllowed(locationView(branch).location.hours, window, deps.now())) {
    throw new AppError('WINDOW_NOT_ALLOWED');
  }
  return window;
}

/** After a failed delivery: the shop counts what came back in good condition, then tries again or stops. */
export function handleReturn(
  deps: Deps,
  actor: Actor,
  id: string,
  input: ReturnInput,
): Promise<SupplierOrderView> {
  return changePart(deps, actor, id, input.version, async (part, session) => {
    requireStatus(part, 'DELIVERY_FAILED');
    for (const { offerId, goodQty } of input.items) {
      const item = part.items.find((entry) => String(entry.offerId) === offerId);
      if (!item) throw invalidField('items', 'has an unknown item');
      if (item.counted) await returnStock(deps, session, lineOf(part, item, actor.userId), goodQty);
    }
    await releaseCash(cashDayOf(part), part.payment.cashSantim, session);
    const message = {
      params: { number: part.number, supplier: part.supplierName },
      link: `order/${String(part.orderId)}`,
      sms: true,
    };
    if (input.action === 'CANCEL') {
      const failed = await latestDelivery(part._id).session(session);
      // Whoever refuses goods that were correct still owes the trip (D-09).
      if (failed?.failure?.reason === 'REFUSED') part.amountDueSantim = part.delivery.feeSantim;
      moveTo(deps, part, 'CANCELLED', actor);
      await notify(deps, session, [part.customerId], 'orderCancelled', message);
      return;
    }
    const window = await newWindow(deps, part, input, session);
    part.delivery.windowStart = window.start;
    part.delivery.windowEnd = window.end;
    part.payment.cashDay = addisDay(window.start);
    const { cashLimit } = await getSettings(session);
    await reserveAgain(deps, session, part, part.payment.cashSantim, cashLimit, actor.userId);
    moveTo(deps, part, 'READY', actor);
    await notify(deps, session, [part.customerId], 'deliveryAgain', message);
  });
}
