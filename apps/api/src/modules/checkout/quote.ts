/**
 * Calculates what an order costs. The quote, the checkout and orders by phone all use this one
 * function, so the customer always pays exactly what was shown (business logic, section 3).
 */
import { createHash } from 'node:crypto';
import {
  type AddressInput,
  addisDay,
  cheapestTruck,
  type DeliveryMethod,
  fitsRoad,
  type GroupChoice,
  isWindowAllowed,
  type LocalText,
  lineTotalSantim,
  loadOf,
  type PaymentMethod,
  type QuoteGroup,
  type QuoteView,
  supplierDeadline,
  type TimeWindow,
  type TruckChoice,
  truckMayDrive,
  type Unit,
  vatInsideSantim,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError, invalidField } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import type { Wanted } from '../cart/cart.service';
import { Category, Product, plainText } from '../catalogue/catalogue.models';
import { estimatedKm } from '../market/market.service';
import { Offer, type OfferDocument } from '../offers/offer.models';
import { findOrderProblem } from '../offers/orderable';
import { cashLeft } from '../orders/cash';
import { hasOverdueRefund } from '../payments/payment.models';
import { getSettings, truckRulesFor } from '../settings/settings.service';
import {
  type LocationDocument,
  locationView,
  Supplier,
  SupplierLocation,
} from '../suppliers/supplier.models';

export interface QuoteInput {
  /** Missing for a caller who has no account yet. */
  customerId?: string;
  wanted: readonly Wanted[];
  address?: AddressInput;
  groups: readonly GroupChoice[];
}
export interface Distance {
  km: number;
  isEstimate: boolean;
}

export interface OrderPart {
  supplierId: string;
  supplierName: string;
  locationId: string;
  method: DeliveryMethod;
  window: TimeWindow;
  respondBy: Date;
  truck: TruckChoice | null;
  distance?: Distance;
  lines: Array<{
    offerId: string;
    productId: string;
    name: LocalText;
    unit: Unit;
    qty: number;
    unitPrice: number;
    vatRateBp: number;
    lineTotal: number;
    confirmedAt: Date;
    counted: boolean;
    nonCash: boolean;
  }>;
  items: number;
  vat: number;
  total: number;
  paymentMethod: PaymentMethod;
  plannedCash: number;
  cashDay: string;
}

const unavailable = (locationId: string, reason: string) =>
  new AppError('SUPPLIER_UNAVAILABLE', { details: { locationId, reason } });

/** Asks for road distances. Must run before a transaction, never inside one. */
export async function findDistances(deps: Deps, input: QuoteInput): Promise<Map<string, Distance>> {
  const found = new Map<string, Distance>();
  const { address } = input;
  if (!address) return found;
  const { distancePercent } = await getSettings();
  const ids = input.groups.filter((group) => group.method === 'DELIVERY').map((group) => group.locationId);
  const branches = await SupplierLocation.find({ _id: { $in: ids } });
  await Promise.all(
    branches.map(async (branch) => {
      const { pin } = locationView(branch).location;
      const road = await deps.roads(pin, address.pin);
      found.set(branch.id, {
        km: road === null ? estimatedKm(pin, address.pin, distancePercent) : Math.ceil(road),
        isEstimate: road === null,
      });
    }),
  );
  return found;
}

/** Refuses with the first reason why this quantity cannot be ordered. */
async function checkLine(deps: Deps, { offerId, qty }: Wanted, session: ClientSession | null): Promise<void> {
  const problem = await findOrderProblem(deps, offerId, qty, session);
  if (!problem) return;
  if (problem === 'BELOW_MINIMUM') throw invalidField('qty', 'is below the minimum or between two steps');
  throw new AppError(problem === 'UNAVAILABLE' ? 'SUPPLIER_UNAVAILABLE' : problem, { details: { offerId } });
}

async function chooseTruck(
  branch: LocationDocument,
  offers: readonly OfferDocument[],
  wanted: readonly Wanted[],
  { address, distance, window }: { address: AddressInput; distance: Distance; window: TimeWindow },
  session: ClientSession | null,
): Promise<TruckChoice> {
  const { deliveryEnabled, maxKm, feeClasses } = locationView(branch).location;
  if (!deliveryEnabled) throw unavailable(branch.id, 'NO_DELIVERY');
  if (distance.km > maxKm) throw unavailable(branch.id, 'TOO_FAR');
  const load = loadOf(
    offers.map((offer) => ({
      qty: wanted.find((item) => item.offerId === offer.id)?.qty ?? 0,
      weightGramsPerUnit: offer.weightGramsPerUnit,
      volumeLitresPerUnit: offer.volumeLitresPerUnit,
    })),
  );
  const widest = address.access?.maxVehicleClass ?? 'HEAVY';
  const fits = feeClasses.filter((fee) => fitsRoad(fee.vehicleClass, widest));
  if (!cheapestTruck(load, distance.km, fits)) throw unavailable(branch.id, 'NO_ACCESS');
  const rules = await truckRulesFor(address.city, session);
  const truck = cheapestTruck(load, distance.km, fits, (fee) => truckMayDrive(rules, fee.capacityKg, window));
  if (!truck)
    throw new AppError('WINDOW_NOT_ALLOWED', { details: { locationId: branch.id, reason: 'TRUCK_HOURS' } });
  return truck;
}

async function buildPart(
  deps: Deps,
  input: QuoteInput,
  choice: GroupChoice,
  distances: ReadonlyMap<string, Distance>,
  session: ClientSession | null,
): Promise<{ part: OrderPart; view: QuoteGroup; confirmStock: boolean }> {
  const { locationId, method } = choice;
  const settings = await getSettings(session);
  const branch = await SupplierLocation.findById(locationId).session(session);
  const supplier = branch && (await Supplier.findById(branch.supplierId).session(session));
  if (!branch || !supplier) throw invalidField('groups', 'has an unknown branch');
  const offers = (
    await Offer.find({ _id: { $in: input.wanted.map((item) => item.offerId) }, locationId }).session(session)
  ).sort((a, b) => a.id.localeCompare(b.id));
  if (offers.length === 0) throw invalidField('groups', 'has a branch without items');
  const wanted = input.wanted.filter((item) => offers.some((offer) => offer.id === item.offerId));
  for (const item of wanted) await checkLine(deps, item, session);
  // A shop that owes a refund gets no new orders until it has paid (DD-06).
  if (await hasOverdueRefund(deps, supplier.id, session)) throw unavailable(locationId, 'BLOCKED');

  const now = deps.now();
  const window = { start: new Date(choice.windowStart), end: new Date(choice.windowEnd) };
  const { hours } = locationView(branch).location;
  const respondBy = supplierDeadline(hours, now, settings.supplierAnswerMinutes);
  if (!isWindowAllowed(hours, window, now) || window.end <= respondBy) {
    throw new AppError('WINDOW_NOT_ALLOWED', { details: { locationId } });
  }

  let truck: TruckChoice | null = null;
  const distance = method === 'DELIVERY' ? distances.get(locationId) : undefined;
  if (method === 'DELIVERY') {
    if (!input.address || !distance) throw invalidField('addressId', 'is needed for a delivery');
    truck = await chooseTruck(branch, offers, wanted, { address: input.address, distance, window }, session);
  }

  const products = await Product.find({ _id: { $in: offers.map((offer) => offer.productId) } }).session(
    session,
  );
  const categories = await Category.find({
    _id: { $in: products.map((product) => product.categoryId) },
  }).session(session);
  const lines: OrderPart['lines'] = offers.map((offer) => {
    const product = products.find((item) => item._id.equals(offer.productId));
    const category = categories.find((item) => product && item._id.equals(product.categoryId));
    const qty = wanted.find((item) => item.offerId === offer.id)?.qty;
    if (!product || !category || !qty) throw new Error(`Offer ${offer.id} is incomplete`);
    return {
      offerId: offer.id,
      productId: product.id,
      name: plainText(product.name),
      unit: offer.sellingUnit,
      qty,
      unitPrice: offer.priceSantim,
      vatRateBp: offer.vatRateBp,
      lineTotal: lineTotalSantim(offer.priceSantim, qty),
      confirmedAt: offer.priceConfirmedAt,
      counted: offer.stockMode === 'COUNTED',
      nonCash: category.nonCashOnly,
    };
  });
  const sum = (pick: (line: (typeof lines)[number]) => number) =>
    lines.reduce((total, line) => total + pick(line), 0);
  const items = sum((line) => line.lineTotal);
  const vat = sum((line) => vatInsideSantim(line.lineTotal, line.vatRateBp));
  const total = items + (truck?.fee ?? 0);

  const cashDay = addisDay(window.start);
  const day = input.customerId && { customerId: input.customerId, supplierId: supplier.id, day: cashDay };
  const free = day ? await cashLeft(day, settings.cashLimit, session) : settings.cashLimit;
  const cashAllowed = Math.min(total - sum((line) => (line.nonCash ? line.lineTotal : 0)), free);
  const plannedCash = choice.plannedCash ?? (choice.paymentMethod === 'CASH' ? total : 0);
  if (plannedCash > total) throw invalidField('plannedCash', 'is more than the total');
  if (plannedCash > cashAllowed) {
    throw new AppError('CASH_LIMIT', { details: { locationId, cashAllowed, total } });
  }

  const part: OrderPart = {
    supplierId: supplier.id,
    supplierName: supplier.tradeName,
    locationId,
    method,
    window,
    respondBy,
    truck,
    ...(distance ? { distance } : {}),
    lines,
    items,
    vat,
    total,
    paymentMethod: choice.paymentMethod,
    plannedCash,
    cashDay,
  };
  const view: QuoteGroup = {
    locationId,
    supplierName: supplier.tradeName,
    method,
    lines: lines.map((line) => {
      const offer = offers.find((item) => item.id === line.offerId);
      return {
        itemId: wanted.find((item) => item.offerId === line.offerId)?.itemId ?? line.offerId,
        offerId: line.offerId,
        name: line.name,
        qty: line.qty,
        unit: line.unit,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
        minQty: offer?.minQtyMilli ?? line.qty,
        stepQty: offer?.stepQtyMilli ?? line.qty,
      };
    }),
    ...(distance ? { distanceKm: distance.km } : {}),
    ...(truck ? { vehicleClass: truck.vehicleClass } : {}),
    trips: truck?.trips ?? 0,
    deliveryFee: truck?.fee ?? 0,
    deliveryIsEstimate: distance?.isEstimate ?? false,
    items,
    vat,
    total,
    cashAllowed,
  };
  return { part, view, confirmStock: lines.some((line) => !line.counted) };
}

/** Everything the customer saw and agreed to. Anything else, such as free cash, may change. */
function fingerprint(address: AddressInput | undefined, parts: readonly OrderPart[]): string {
  const seen = parts.map((part) => [
    part.locationId,
    part.method,
    part.window.start.toISOString(),
    part.window.end.toISOString(),
    part.paymentMethod,
    part.plannedCash,
    part.truck,
    part.vat,
    part.total,
    part.lines.map((line) => [line.offerId, line.qty, line.unitPrice, line.vatRateBp]),
  ]);
  return createHash('sha256')
    .update(JSON.stringify([address ?? null, seen]))
    .digest('hex');
}

export async function buildQuote(
  deps: Deps,
  input: QuoteInput,
  distances: ReadonlyMap<string, Distance>,
  session: ClientSession | null = null,
): Promise<{ parts: OrderPart[]; view: QuoteView }> {
  const built = [];
  for (const choice of input.groups) built.push(await buildPart(deps, input, choice, distances, session));
  const parts = built.map((entry) => entry.part);
  const warnings = [
    ...(built.some((entry) => entry.view.deliveryIsEstimate) ? ['DISTANCE_ESTIMATED'] : []),
    ...(built.some((entry) => entry.confirmStock) ? ['STOCK_NOT_COUNTED'] : []),
  ];
  return {
    parts,
    view: {
      quoteHash: fingerprint(input.address, parts),
      groups: built.map((entry) => entry.view),
      total: parts.reduce((total, part) => total + part.total, 0),
      warnings,
    },
  };
}
