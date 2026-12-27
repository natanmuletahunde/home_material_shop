import {
  type ConfirmPrices,
  type ConfirmResult,
  EXPIRING_MS,
  type HideInput,
  type OfferInput,
  type OfferPatch,
  type OfferState,
  type OfferView,
  type Pack,
  type Page,
  packProblems,
  searchTokens,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { Category, type CategoryDocument, Product, plainText } from '../catalogue/catalogue.models';
import { countView, Inventory } from '../inventory/inventory.models';
import { openStock } from '../inventory/stock.service';
import { Supplier, type SupplierDocument, SupplierLocation } from '../suppliers/supplier.models';
import { ownSupplierId } from '../suppliers/supplier.service';
import { Offer, type OfferDocument, PriceHistory } from './offer.models';

const HOUR_MS = 60 * 60_000;

/** Every offer query of a shop starts from this. Staff reach only the branches they work at (SEC-01). */
export function ownOffers(actor: Actor) {
  const staff = actor.role.role === 'supplier_staff';
  return {
    supplierId: ownSupplierId(actor),
    ...(staff ? { locationId: { $in: actor.role.locationIds ?? [] } } : {}),
  };
}

async function requireBranch(actor: Actor, locationId: string, session: ClientSession): Promise<void> {
  const staff = actor.role.role === 'supplier_staff';
  const allowed = !staff || actor.role.locationIds?.includes(locationId);
  const filter = { _id: locationId, supplierId: ownSupplierId(actor), active: true };
  if (!allowed || !(await SupplierLocation.exists(filter).session(session))) {
    throw invalidField('locationId', 'is not one of your branches');
  }
}

async function activeItem(productId: string, session: ClientSession) {
  const product = await Product.findOne({ _id: productId, status: 'ACTIVE' }).session(session);
  const category = product && (await Category.findById(product.categoryId).session(session));
  if (!category?.active) throw invalidField('productId', 'is not an active item');
  return category;
}

/** The seller must be allowed to sell these goods, and may only charge VAT when registered for it. */
async function checkSeller(
  supplierId: string,
  category: CategoryDocument,
  vatRateBp: number,
  session: ClientSession,
): Promise<void> {
  const supplier = await Supplier.findById(supplierId).session(session);
  if (!supplier || supplier.status === 'REJECTED') throw new AppError('INVALID_STATUS');
  if (!licenceCovers(supplier, category)) throw new AppError('LICENCE_NEEDED');
  if (vatRateBp > 0 && !supplier.vatRegistered) {
    throw invalidField('vatRateBp', 'needs a VAT registration');
  }
}

export function licenceCovers(
  supplier: SupplierDocument,
  category: Pick<CategoryDocument, 'requiredLicence'>,
): boolean {
  if (category.requiredLicence.length === 0) return true;
  const licensed = searchTokens(supplier.licence.categories.join(' '));
  return category.requiredLicence.some((entry) =>
    searchTokens(entry).every((word) => licensed.includes(word)),
  );
}

function checkPack(pack: Pack, category: CategoryDocument): void {
  const fields = packProblems(pack, category);
  if (fields.length === 0) return;
  throw new AppError('VALIDATION', {
    fields: fields.map((path) => ({ path, message: 'does not fit the unit' })),
  });
}

function offerInput(offer: OfferDocument): OfferInput {
  return {
    productId: String(offer.productId),
    locationId: String(offer.locationId),
    unit: offer.sellingUnit,
    comparisonFactor: offer.comparisonFactorMilli,
    price: offer.priceSantim,
    vatRateBp: offer.vatRateBp === 0 ? 0 : 1500,
    minQty: offer.minQtyMilli,
    stepQty: offer.stepQtyMilli,
    weightGramsPerUnit: offer.weightGramsPerUnit,
    volumeLitresPerUnit: offer.volumeLitresPerUnit,
    stockMode: offer.stockMode,
  };
}

async function toViews(offers: OfferDocument[], session: ClientSession | null = null): Promise<OfferView[]> {
  const ids = offers.map((offer) => offer._id);
  const productIds = offers.map((offer) => offer.productId);
  const products = await Product.find({ _id: { $in: productIds } }).session(session);
  const categoryIds = products.map((product) => product.categoryId);
  const categories = await Category.find({ _id: { $in: categoryIds } }).session(session);
  const counts = await Inventory.find({ offerId: { $in: ids } }).session(session);
  return offers.map((offer) => {
    const product = products.find((item) => item._id.equals(offer.productId));
    const category = categories.find((item) => product && item._id.equals(product.categoryId));
    if (!product || !category) throw new Error(`Offer ${offer.id} has no item`);
    const count = counts.find((item) => item.offerId.equals(offer._id));
    return {
      id: offer.id,
      offer: offerInput(offer),
      productName: plainText(product.name),
      comparisonUnit: category.comparisonUnit,
      confirmedAt: offer.priceConfirmedAt.toISOString(),
      validUntil: offer.priceValidUntil.toISOString(),
      active: offer.active,
      hidden: offer.hiddenByAdmin,
      ...(offer.hiddenByAdmin && offer.hiddenReason ? { hiddenReason: offer.hiddenReason } : {}),
      ...(offer.stockMode === 'COUNTED' && count ? { stock: countView(count) } : {}),
    };
  });
}

async function toView(offer: OfferDocument, session: ClientSession | null = null): Promise<OfferView> {
  const [view] = await toViews([offer], session);
  if (!view) throw new Error('Offer was not found');
  return view;
}

const confirmedAt = (now: Date, hours: number) => ({
  priceConfirmedAt: now,
  priceValidUntil: new Date(now.getTime() + hours * HOUR_MS),
});

async function writePrice(deps: Deps, actor: Actor, offer: OfferDocument, session: ClientSession) {
  const { _id, priceSantim, vatRateBp } = offer;
  await PriceHistory.create(
    [{ offerId: _id, priceSantim, vatRateBp, changedBy: actor.userId, at: deps.now() }],
    { session },
  );
}

export async function createOffer(deps: Deps, actor: Actor, input: OfferInput): Promise<OfferView> {
  const supplierId = ownSupplierId(actor);
  return inTransaction(async (session) => {
    await requireBranch(actor, input.locationId, session);
    const category = await activeItem(input.productId, session);
    await checkSeller(supplierId, category, input.vatRateBp, session);
    checkPack(input, category);
    const [offer] = await Offer.create(
      [
        {
          productId: input.productId,
          supplierId,
          locationId: input.locationId,
          sellingUnit: input.unit,
          comparisonFactorMilli: input.comparisonFactor,
          priceSantim: input.price,
          vatRateBp: input.vatRateBp,
          minQtyMilli: input.minQty,
          stepQtyMilli: input.stepQty,
          weightGramsPerUnit: input.weightGramsPerUnit,
          volumeLitresPerUnit: input.volumeLitresPerUnit,
          stockMode: input.stockMode,
          ...confirmedAt(deps.now(), category.priceValidHours),
        },
      ],
      { session },
    );
    if (!offer) throw new Error('Offer was not created');
    await writePrice(deps, actor, offer, session);
    if (input.stockMode === 'COUNTED') {
      const stock = { opening: input.openingStock ?? 0, lowStock: input.lowStock ?? 0 };
      await openStock(deps, session, offer.id, actor.userId, stock);
    }
    return toView(offer, session);
  }).catch((error: unknown) => {
    throw isDuplicateKey(error, 'sellingUnit') ? new AppError('ALREADY_EXISTS') : error;
  });
}

const PACK_FIELDS = [
  'comparisonFactor',
  'weightGramsPerUnit',
  'volumeLitresPerUnit',
  'minQty',
  'stepQty',
  'lowStock',
] as const;

export async function updateOffer(
  deps: Deps,
  actor: Actor,
  id: string,
  patch: OfferPatch,
): Promise<OfferView> {
  return inTransaction(async (session) => {
    const offer = await Offer.findOne({ _id: id, ...ownOffers(actor) }).session(session);
    if (!offer) throw new AppError('NOT_FOUND');
    const before = offerInput(offer);
    const { lowStock, active = offer.active, ...terms } = patch;
    const after: OfferInput = { ...before, ...terms };

    const product = await Product.findById(offer.productId).session(session);
    const category = await Category.findById(product?.categoryId).session(session);
    if (!product || !category) throw new Error(`Offer ${id} has no item`);
    if (active && !offer.active) {
      // Much may have changed while it was not for sale.
      if (product.status !== 'ACTIVE') throw new AppError('INVALID_STATUS');
      await requireBranch(actor, before.locationId, session);
    }
    if (active) await checkSeller(String(offer.supplierId), category, after.vatRateBp, session);
    if (PACK_FIELDS.some((field) => patch[field] !== undefined)) checkPack({ ...after, lowStock }, category);

    offer.set({
      active,
      comparisonFactorMilli: after.comparisonFactor,
      priceSantim: after.price,
      vatRateBp: after.vatRateBp,
      minQtyMilli: after.minQty,
      stepQtyMilli: after.stepQty,
      weightGramsPerUnit: after.weightGramsPerUnit,
      volumeLitresPerUnit: after.volumeLitresPerUnit,
      stockMode: after.stockMode,
    });
    // Whoever sends a price has just looked at it, also when it stayed the same.
    if (patch.price !== undefined || patch.vatRateBp !== undefined) {
      offer.set(confirmedAt(deps.now(), category.priceValidHours));
      const changed = before.price !== after.price || before.vatRateBp !== after.vatRateBp;
      if (changed) await writePrice(deps, actor, offer, session);
    }
    await offer.save({ session });
    if (after.stockMode === 'COUNTED') {
      if (!(await Inventory.exists({ offerId: id }).session(session))) {
        await openStock(deps, session, id, actor.userId, { opening: 0, lowStock: lowStock ?? 0 });
      } else if (lowStock !== undefined) {
        await Inventory.updateOne({ offerId: id }, { $set: { lowStockMilli: lowStock } }, { session });
      }
    }
    return toView(offer, session);
  });
}

export async function getOffer(actor: Actor, id: string): Promise<OfferView> {
  const offer = await Offer.findOne({ _id: id, ...ownOffers(actor) });
  if (!offer) throw new AppError('NOT_FOUND');
  return toView(offer);
}

/** The same states as `offerState` in the shared package, as database conditions. */
function stateFilter(state: OfferState, now: Date) {
  if (state === 'INACTIVE') return { active: false };
  const soon = new Date(now.getTime() + EXPIRING_MS);
  const until = { VALID: { $gt: soon }, EXPIRING: { $gt: now, $lte: soon }, EXPIRED: { $lte: now } };
  return { active: true, priceValidUntil: until[state] };
}

export async function listOffers(
  deps: Deps,
  actor: Actor,
  query: { locationId?: string; state?: OfferState; cursor?: string; limit: number },
): Promise<Page<OfferView>> {
  const offers = await Offer.find({
    $and: [ownOffers(actor), query.locationId ? { locationId: query.locationId } : {}],
    ...beforeCursor(query.cursor),
    ...(query.state ? stateFilter(query.state, deps.now()) : {}),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(offers, query.limit, (offer) => offer);
  return { ...page, items: await toViews(page.items) };
}

/** One tap in the morning: "these prices are still right" (FR-CAT-05). */
export async function confirmPrices(
  deps: Deps,
  actor: Actor,
  { locationId, offerIds }: ConfirmPrices,
): Promise<ConfirmResult> {
  return inTransaction(async (session) => {
    await requireBranch(actor, locationId, session);
    const filter = {
      supplierId: ownSupplierId(actor),
      locationId,
      active: true,
      ...(offerIds ? { _id: { $in: offerIds } } : {}),
    };
    const productIds = await Offer.distinct('productId', filter).session(session);
    const products = await Product.find({ _id: { $in: productIds } }).session(session);
    const categories = await Category.find({
      _id: { $in: products.map((product) => product.categoryId) },
    }).session(session);

    const now = deps.now();
    let confirmed = 0;
    let earliest: Date | undefined;
    for (const category of categories) {
      const items = products.filter((product) => product.categoryId.equals(category._id));
      const confirmation = confirmedAt(now, category.priceValidHours);
      const result = await Offer.updateMany(
        { $and: [filter, { productId: { $in: items.map((item) => item._id) } }] },
        { $set: confirmation },
        { session },
      );
      confirmed += result.matchedCount;
      if (!earliest || confirmation.priceValidUntil < earliest) earliest = confirmation.priceValidUntil;
    }
    return { confirmed, ...(earliest ? { validUntilEarliest: earliest.toISOString() } : {}) };
  });
}

export async function hideOffer(
  deps: Deps,
  actor: Actor,
  id: string,
  { hidden, reason }: HideInput,
): Promise<OfferView> {
  return inTransaction(async (session) => {
    const offer = await Offer.findById(id).session(session);
    if (!offer) throw new AppError('NOT_FOUND');
    offer.set({ hiddenByAdmin: hidden, hiddenReason: hidden ? reason : undefined });
    await offer.save({ session });
    const action = hidden ? 'OFFER_HIDDEN' : 'OFFER_SHOWN';
    await writeAudit(deps, actor, action, { type: 'offer', id }, { after: { reason } }, session);
    return toView(offer, session);
  });
}
