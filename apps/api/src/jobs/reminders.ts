import { addisDay } from '@hm/shared';
import { notify, wasNotified } from '../modules/notifications/notification.service';
import { Offer } from '../modules/offers/offer.models';
import { SupplierOrder } from '../modules/orders/order.models';
import { Supplier } from '../modules/suppliers/supplier.models';
import { inTransaction } from '../platform/database';
import type { Deps } from '../platform/http';

const HOUR = 3_600_000;
const START_HOUR = 8;
/** Prices that end before the shops close are worth confirming in the morning. */
const AHEAD_MS = 10 * HOUR;

/** Job: every morning at 8, asks shops to confirm prices that have expired or will expire today. */
export async function remindPrices(deps: Deps): Promise<number> {
  const now = deps.now();
  const day = addisDay(now);
  if (now.getTime() < Date.parse(`${day}T00:00:00+03:00`) + START_HOUR * HOUR) return 0;
  const counts = await Offer.aggregate<{ _id: unknown; count: number }>([
    { $match: { active: true, priceValidUntil: { $lt: new Date(now.getTime() + AHEAD_MS) } } },
    { $group: { _id: '$supplierId', count: { $sum: 1 } } },
  ]);
  let sent = 0;
  for (const { _id, count } of counts) {
    const onceKey = `prices:${String(_id)}:${day}`;
    const done = await inTransaction(async (session) => {
      const supplier = await Supplier.findOne({ _id, status: 'APPROVED' }).session(session);
      if (!supplier || (await wasNotified(onceKey, session))) return false;
      const options = { params: { count }, link: 'prices', sms: true, onceKey };
      await notify(deps, session, [supplier.ownerUserId], 'priceReminder', options);
      return true;
    });
    if (done) sent += 1;
  }
  return sent;
}

/** Job: distances that came from Google may be kept for 30 days at most. */
export async function removeOldDistances(deps: Deps): Promise<number> {
  const limit = new Date(deps.now().getTime() - 30 * 24 * HOUR);
  const cleaned = await SupplierOrder.updateMany(
    { createdAt: { $lt: limit }, 'delivery.distanceKm': { $exists: true }, 'delivery.isEstimate': false },
    { $unset: { 'delivery.distanceKm': 1 } },
  );
  return cleaned.modifiedCount;
}
