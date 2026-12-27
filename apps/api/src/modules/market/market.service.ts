/** What customers can find: items, the offers for one item side by side, and shops nearby. */
import {
  cheapestTruck,
  comparisonPriceSantim,
  fitsUnit,
  fixedFactor,
  isOpenAt,
  licenceIsValid,
  lineTotalSantim,
  loadOf,
  type OfferComparison,
  type OfferObstacle,
  type Page,
  type Pin,
  type ProductCard,
  type PublicLocation,
  searchTokens,
  straightKm,
  type Unit,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { escapeRegex, pageOf } from '../../platform/paging';
import { Category, type CategoryDocument, Product, plainText } from '../catalogue/catalogue.models';
import { productView } from '../catalogue/product.service';
import { Inventory } from '../inventory/inventory.models';
import { Offer, type OfferDocument } from '../offers/offer.models';
import { licenceCovers } from '../offers/offer.service';
import { getSettings } from '../settings/settings.service';
import {
  type LocationDocument,
  locationView,
  Supplier,
  type SupplierDocument,
  SupplierLocation,
} from '../suppliers/supplier.models';
import { ratingOf } from '../suppliers/supplier.service';

/** More matches than this are cut off. A pilot catalogue has a few hundred items (NFR-02). */
const MOST = 500;

export function publicLocation(
  deps: Deps,
  branch: LocationDocument,
  supplierName: string,
  distanceKm?: number,
): PublicLocation {
  const { name, pin, hours } = locationView(branch).location;
  return {
    id: branch.id,
    supplierId: String(branch.supplierId),
    supplierName,
    name,
    pin,
    hours,
    openNow: isOpenAt(hours, deps.now()),
    ...(distanceKm === undefined ? {} : { distanceKm }),
  };
}

const pinOf = (branch: LocationDocument): Pin => locationView(branch).location.pin;
/** Lists use an estimate for every shop. The quote asks for the real road distance. */
export const estimatedKm = (from: Pin, to: Pin, percent: number): number =>
  Math.ceil((straightKm(from, to) * percent) / 100);

export interface MarketOffer {
  offer: OfferDocument;
  supplier: SupplierDocument;
  branch: LocationDocument;
  category: CategoryDocument;
  /** Free quantity. Undefined when the shop checks its stock for each order. */
  available: number | undefined;
}

/** Offers of approved shops that customers may see, also those whose price has expired. */
export async function marketOffers(
  deps: Deps,
  filter: Record<string, unknown>,
  session: ClientSession | null = null,
): Promise<MarketOffer[]> {
  const offers = await Offer.find({ ...filter, active: true, hiddenByAdmin: false }).session(session);
  const ids = <T>(pick: (offer: OfferDocument) => T) => ({ $in: offers.map(pick) });
  const suppliers = await Supplier.find({ _id: ids((offer) => offer.supplierId), status: 'APPROVED' });
  const branches = await SupplierLocation.find({ _id: ids((offer) => offer.locationId), visible: true });
  const products = await Product.find({ _id: ids((offer) => offer.productId), status: 'ACTIVE' });
  const categories = await Category.find({
    _id: { $in: products.map((product) => product.categoryId) },
    active: true,
  });
  const counts = await Inventory.find({ offerId: ids((offer) => offer._id) });
  const byId = <T extends { id: string }>(records: T[]) =>
    new Map(records.map((record) => [record.id, record]));
  const [supplierOf, branchOf, productOf, categoryOf] = [
    byId(suppliers),
    byId(branches),
    byId(products),
    byId(categories),
  ];
  const stockOf = new Map(counts.map((count) => [String(count.offerId), count]));

  return offers.flatMap((offer) => {
    const supplier = supplierOf.get(String(offer.supplierId));
    const branch = branchOf.get(String(offer.locationId));
    const category = categoryOf.get(String(productOf.get(String(offer.productId))?.categoryId));
    if (!supplier || !branch || !category) return [];
    if (!licenceIsValid(supplier.licence.expiresAt, deps.now()) || !licenceCovers(supplier, category))
      return [];
    const stock = stockOf.get(offer.id);
    const available =
      offer.stockMode === 'COUNTED' ? (stock ? stock.onHandMilli - stock.reservedMilli : 0) : undefined;
    return [{ offer, supplier, branch, category, available }];
  });
}

interface ProductSearch {
  q?: string | undefined;
  categoryId?: string | undefined;
  /** Only what this shop sells, with its own prices. */
  supplierId?: string | undefined;
  city?: string | undefined;
  minRating?: number | undefined;
  availableOnly?: 'true' | 'false' | undefined;
  sort?: 'RELEVANCE' | 'PRICE' | 'DISTANCE' | undefined;
  lat?: number | undefined;
  lng?: number | undefined;
  cursor?: string | undefined;
  limit: number;
}

const sameCity = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function searchProducts(deps: Deps, query: ProductSearch): Promise<Page<ProductCard>> {
  const words = searchTokens(query.q ?? '').map((word) => ({
    searchTokens: { $regex: `^${escapeRegex(word)}` },
  }));
  const inCategory = query.categoryId
    ? await Category.find({ $or: [{ _id: query.categoryId }, { parentId: query.categoryId }] }).distinct(
        '_id',
      )
    : undefined;
  const fromShop = query.supplierId
    ? await Offer.find({ supplierId: query.supplierId, active: true }).distinct('productId')
    : undefined;
  const products = await Product.find({
    status: 'ACTIVE',
    ...(inCategory ? { categoryId: { $in: inCategory } } : {}),
    ...(fromShop ? { _id: { $in: fromShop } } : {}),
    ...(words.length > 0 ? { $and: words } : {}),
  })
    .sort({ 'name.en': 1 })
    .limit(MOST);
  const categories = await Category.find({
    _id: { $in: products.map((item) => item.categoryId) },
    active: true,
  });
  const now = deps.now();
  const minRating = (query.minRating ?? 0) * 10_000;
  const place =
    query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;
  const offers = (await marketOffers(deps, { productId: { $in: products.map((item) => item._id) } })).filter(
    ({ offer, branch, supplier, available }) =>
      offer.priceValidUntil > now &&
      (available === undefined || available >= offer.minQtyMilli) &&
      (!query.supplierId || offer.supplierId.equals(query.supplierId)) &&
      (!query.city || sameCity(branch.address.city, query.city)) &&
      ratingOf(supplier).ratingAverageBp >= minRating,
  );
  const filtered = Boolean(
    query.city || query.minRating || query.supplierId || query.availableOnly === 'true',
  );

  const found = products.flatMap((product) => {
    const category = categories.find((item) => item._id.equals(product.categoryId));
    if (!category) return [];
    const mine = offers.filter(({ offer }) => offer.productId.equals(product._id));
    if (filtered && mine.length === 0) return [];
    const prices = mine.map(({ offer }) =>
      comparisonPriceSantim(offer.priceSantim, offer.comparisonFactorMilli),
    );
    const distances = place ? mine.map(({ branch }) => straightKm(place, pinOf(branch))) : [];
    return [
      {
        product,
        unit: category.comparisonUnit,
        count: mine.length,
        price: prices.length > 0 ? Math.max(1, Math.min(...prices)) : Number.POSITIVE_INFINITY,
        km: distances.length > 0 ? Math.min(...distances) : Number.POSITIVE_INFINITY,
      },
    ];
  });
  // Items that somebody sells come first. The names were sorted by the database already.
  const compare = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  if (query.sort === 'PRICE') found.sort((a, b) => compare(a.price, b.price));
  else if (query.sort === 'DISTANCE' && place) found.sort((a, b) => compare(a.km, b.km));
  else found.sort((a, b) => compare(a.count > 0 ? 0 : 1, b.count > 0 ? 0 : 1));

  const page = pageOf(found, query.cursor, query.limit);
  const cards = page.items.map(async ({ product, unit, count, price }): Promise<ProductCard> => {
    const [imageUrl] = (await productView(deps, product)).imageUrls;
    return {
      id: product.id,
      name: plainText(product.name),
      offerCount: count,
      unit,
      ...(imageUrl ? { imageUrl } : {}),
      ...(Number.isFinite(price) ? { fromPrice: price } : {}),
    };
  });
  return { ...page, items: await Promise.all(cards) };
}

/** Rounds a wanted quantity up to what the shop sells. */
function sellable(offer: OfferDocument, wanted: number): number {
  const min = offer.minQtyMilli;
  if (wanted <= min) return min;
  return min + Math.ceil((wanted - min) / offer.stepQtyMilli) * offer.stepQtyMilli;
}

/** How many comparison units one of this unit holds, when that can be known. */
function factorOf(unit: Unit, offers: readonly MarketOffer[]): number | undefined {
  const known = offers.find(({ offer }) => offer.sellingUnit === unit)?.offer.comparisonFactorMilli;
  const comparisonUnit = offers[0]?.category.comparisonUnit;
  if (known || !comparisonUnit) return known;
  const grams = { KG: 1000, BAG_50KG: 50_000, QUINTAL: 100_000 }[unit as 'KG'] ?? 0;
  if (unit !== comparisonUnit && !grams) return undefined;
  return (
    fixedFactor({ unit, weightGramsPerUnit: grams, volumeLitresPerUnit: 0 }, comparisonUnit) || undefined
  );
}

export async function compareOffers(
  deps: Deps,
  productId: string,
  query: { qty: number; unit: Unit; lat?: number; lng?: number; cursor?: string; limit: number },
): Promise<Page<OfferComparison>> {
  if (!(await Product.exists({ _id: productId, status: 'ACTIVE' }))) throw new AppError('NOT_FOUND');
  const all = await marketOffers(deps, { productId });
  const { distancePercent } = await getSettings();
  const factor = factorOf(query.unit, all);
  const place =
    query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;

  const rows = all.flatMap(({ offer, supplier, branch, available }): OfferComparison[] => {
    let wanted = query.qty;
    if (offer.sellingUnit !== query.unit) {
      if (!factor) return [];
      const exact = Math.ceil((query.qty * factor) / offer.comparisonFactorMilli);
      wanted = fitsUnit(offer.sellingUnit, exact) ? exact : Math.ceil(exact / 1000) * 1000;
    }
    const qty = sellable(offer, wanted);
    const items = lineTotalSantim(offer.priceSantim, qty);
    const km = place ? estimatedKm(pinOf(branch), place, distancePercent) : undefined;
    const { enabled, maxKm } = branch.delivery;
    const load = loadOf([
      {
        qty,
        weightGramsPerUnit: offer.weightGramsPerUnit,
        volumeLitresPerUnit: offer.volumeLitresPerUnit,
      },
    ]);
    const truck =
      km !== undefined && enabled && km <= maxKm
        ? cheapestTruck(load, km, locationView(branch).location.feeClasses)
        : null;
    let reason: OfferObstacle | undefined;
    if (offer.priceValidUntil <= deps.now()) reason = 'PRICE_EXPIRED';
    else if (available !== undefined && available < qty) reason = 'OUT_OF_STOCK';
    else if (!enabled || (km !== undefined && !truck)) reason = 'NO_DELIVERY';
    return [
      {
        offerId: offer.id,
        supplierId: supplier.id,
        supplierName: supplier.tradeName,
        locationId: branch.id,
        locationName: branch.name,
        ...ratingOf(supplier),
        qty,
        minQty: offer.minQtyMilli,
        stepQty: offer.stepQtyMilli,
        unit: offer.sellingUnit,
        unitPrice: offer.priceSantim,
        comparisonPrice: Math.max(1, comparisonPriceSantim(offer.priceSantim, offer.comparisonFactorMilli)),
        vatRateBp: offer.vatRateBp,
        deliveryIsEstimate: true,
        confirmedAt: offer.priceConfirmedAt.toISOString(),
        // Without delivery the goods can still be collected.
        orderable: reason === undefined || reason === 'NO_DELIVERY',
        ...(km === undefined ? {} : { distanceKm: km }),
        ...(truck ? { deliveryFee: truck.fee, deliveredTotal: items + truck.fee } : {}),
        ...(reason ? { reason } : {}),
      },
    ];
  });
  /** Orderable first, then those with delivery, then by what the customer pays in the end. */
  const rank = (row: OfferComparison) => (row.orderable ? 0 : 2) + (row.reason === 'NO_DELIVERY' ? 1 : 0);
  const cost = (row: OfferComparison) => row.deliveredTotal ?? row.comparisonPrice;
  rows.sort((a, b) => rank(a) - rank(b) || cost(a) - cost(b));
  return pageOf(rows, query.cursor, query.limit);
}

export async function searchSuppliers(
  deps: Deps,
  query: {
    lat?: number;
    lng?: number;
    radiusKm?: number;
    categoryId?: string;
    city?: string;
    cursor?: string;
    limit: number;
  },
): Promise<Page<PublicLocation>> {
  const place =
    query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;
  const near = place && {
    $geoWithin: { $centerSphere: [[place.lng, place.lat], (query.radiusKm ?? 50) / 6371] },
  };
  const selling = query.categoryId
    ? await Offer.find({
        active: true,
        hiddenByAdmin: false,
        productId: {
          $in: await Product.find({ categoryId: query.categoryId, status: 'ACTIVE' }).distinct('_id'),
        },
      }).distinct('locationId')
    : undefined;
  const branches = await SupplierLocation.find({
    visible: true,
    ...(near ? { pin: near } : {}),
    ...(selling ? { _id: { $in: selling } } : {}),
    ...(query.city
      ? { 'address.city': { $regex: `^${escapeRegex(query.city.trim())}$`, $options: 'i' } }
      : {}),
  })
    .sort({ name: 1 })
    .limit(MOST);
  const suppliers = await Supplier.find({
    _id: { $in: branches.map((branch) => branch.supplierId) },
    status: 'APPROVED',
  });
  const now = deps.now();
  const rows = branches.flatMap((branch) => {
    const supplier = suppliers.find((item) => item._id.equals(branch.supplierId));
    if (!supplier || !licenceIsValid(supplier.licence.expiresAt, now)) return [];
    const km = place ? Math.ceil(straightKm(place, pinOf(branch))) : undefined;
    return [publicLocation(deps, branch, supplier.tradeName, km)];
  });
  if (place) rows.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  return pageOf(rows, query.cursor, query.limit);
}
