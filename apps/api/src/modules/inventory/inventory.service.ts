import { fitsUnit, type Page, type StockAdjust, type StockChangeView, type StockView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { Product, plainText } from '../catalogue/catalogue.models';
import { Offer, type OfferDocument } from '../offers/offer.models';
import { ownOffers } from '../offers/offer.service';
import { User } from '../users/user.model';
import { countView, Inventory, type InventoryDocument, InventoryTransaction } from './inventory.models';
import { changeStock } from './stock.service';

async function toViews(
  offers: OfferDocument[],
  counts: InventoryDocument[],
  session: ClientSession | null = null,
): Promise<StockView[]> {
  const products = await Product.find({ _id: { $in: offers.map((offer) => offer.productId) } }).session(
    session,
  );
  return counts.map((count) => {
    const offer = offers.find((item) => item._id.equals(count.offerId));
    const product = products.find((item) => offer && item._id.equals(offer.productId));
    if (!offer || !product) throw new Error(`Stock ${count.id} has no offer`);
    return {
      offerId: offer.id,
      productName: plainText(product.name),
      unit: offer.sellingUnit,
      count: countView(count),
    };
  });
}

export async function listStock(
  actor: Actor,
  query: { locationId?: string; lowOnly?: 'true' | 'false'; cursor?: string; limit: number },
): Promise<Page<StockView>> {
  const offers = await Offer.find({
    $and: [ownOffers(actor), query.locationId ? { locationId: query.locationId } : {}],
    active: true,
    stockMode: 'COUNTED',
  });
  const isLow = { $lte: [{ $subtract: ['$onHandMilli', '$reservedMilli'] }, '$lowStockMilli'] };
  const counts = await Inventory.find({
    ...beforeCursor(query.cursor),
    offerId: { $in: offers.map((offer) => offer._id) },
    ...(query.lowOnly === 'true' ? { lowStockMilli: { $gt: 0 }, $expr: isLow } : {}),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(counts, query.limit, (count) => count);
  return { ...page, items: await toViews(offers, page.items) };
}

/**
 * The key makes resending safe: a request that was already carried out changes nothing and answers
 * with the stock as it is now.
 */
export async function adjustStock(
  deps: Deps,
  actor: Actor,
  offerId: string,
  { onHandDelta, reason }: StockAdjust,
  key: string,
): Promise<StockView> {
  const operationKey = `adjust:${offerId}:${key}`;
  const run = () =>
    inTransaction(async (session) => {
      const offer = await Offer.findOne({ _id: offerId, ...ownOffers(actor) }).session(session);
      if (!offer) throw new AppError('NOT_FOUND');
      if (offer.stockMode !== 'COUNTED') throw new AppError('INVALID_STATUS');
      if (!fitsUnit(offer.sellingUnit, onHandDelta))
        throw invalidField('onHandDelta', 'does not fit the unit');
      const done = await InventoryTransaction.findOne({ operationKey }).session(session);
      if (done && (done.onHandDeltaMilli !== onHandDelta || done.reason !== reason)) {
        throw new AppError('IDEMPOTENCY_MISMATCH');
      }
      const change = {
        offerId,
        type: 'ADJUST',
        onHand: onHandDelta,
        reserved: 0,
        operationKey,
        actorId: actor.userId,
        reason,
      } as const;
      const stock = done
        ? await Inventory.findOne({ offerId }).session(session)
        : await changeStock(deps, session, change);
      if (!stock) {
        if (onHandDelta < 0) throw new AppError('BELOW_RESERVED');
        throw invalidField('onHandDelta', 'is too much');
      }
      const [view] = await toViews([offer], [stock], session);
      if (!view) throw new Error('Stock was not found');
      return view;
    });
  return run().catch((error: unknown) => {
    // The same request arrived twice at the same moment. Now the first one is finished.
    if (isDuplicateKey(error, 'operationKey')) return run();
    throw error;
  });
}

export async function stockHistory(
  actor: Actor,
  offerId: string,
  { cursor, limit }: { cursor?: string; limit: number },
): Promise<Page<StockChangeView>> {
  if (!(await Offer.exists({ _id: offerId, ...ownOffers(actor) }))) throw new AppError('NOT_FOUND');
  const entries = await InventoryTransaction.find({ offerId, ...beforeCursor(cursor) })
    .sort({ _id: -1 })
    .limit(limit + 1);
  const people = await User.find({ _id: { $in: entries.map((entry) => entry.actorId).filter(Boolean) } });
  const names = new Map(people.map((user) => [user.id, user.name]));
  return toPage(entries, limit, (entry) => {
    const byName = names.get(String(entry.actorId));
    return {
      id: entry.id,
      type: entry.type,
      onHandDelta: entry.onHandDeltaMilli,
      reservedDelta: entry.reservedDeltaMilli,
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(byName ? { byName } : {}),
      at: entry.createdAt.toISOString(),
    };
  });
}
