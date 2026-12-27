/** What other modules may do to offers. Uses only the models, so that no module depends on itself. */
import type { ClientSession, Types } from 'mongoose';
import type { Deps } from '../../platform/http';
import { Offer, PriceHistory } from './offer.models';

/** The shop must confirm every price again before customers can order. */
export async function expirePrices(deps: Deps, supplierId: string, session: ClientSession): Promise<void> {
  const now = deps.now();
  await Offer.updateMany(
    { supplierId, priceValidUntil: { $gt: now } },
    { $set: { priceValidUntil: now } },
    { session },
  );
}

/** A shorter limit applies at once. A longer one applies from the next confirmation. */
export async function shortenPrices(
  productIds: readonly Types.ObjectId[],
  hours: number,
  session: ClientSession,
): Promise<void> {
  const limit = { $dateAdd: { startDate: '$priceConfirmedAt', unit: 'hour', amount: hours } };
  await Offer.updateMany(
    { productId: { $in: productIds } },
    [{ $set: { priceValidUntil: { $min: ['$priceValidUntil', limit] } } }],
    { session, updatePipeline: true },
  );
}

/** Goods of a closed branch are no longer for sale. */
export async function deactivateBranchOffers(locationId: string, session: ClientSession): Promise<void> {
  await Offer.updateMany({ locationId, active: true }, { $set: { active: false } }, { session });
}

/** Prices include VAT, so none of them can be trusted after the shop's VAT registration changed. */
export async function vatRegistrationChanged(
  deps: Deps,
  supplier: { id: string; vatRegistered: boolean },
  changedBy: string,
  session: ClientSession,
): Promise<void> {
  await expirePrices(deps, supplier.id, session);
  if (supplier.vatRegistered) return;
  const taxed = await Offer.find({ supplierId: supplier.id, vatRateBp: { $ne: 0 } }).session(session);
  if (taxed.length === 0) return;
  await Offer.updateMany(
    { _id: { $in: taxed.map((offer) => offer._id) } },
    { $set: { vatRateBp: 0 } },
    { session },
  );
  const at = deps.now();
  const entries = taxed.map(({ _id, priceSantim }) => ({
    offerId: _id,
    priceSantim,
    vatRateBp: 0,
    changedBy,
    at,
  }));
  await PriceHistory.insertMany(entries, { session });
}
