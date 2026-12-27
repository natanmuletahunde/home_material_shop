import { type CartGroup, type CartLine, type CartView, fitsUnit, lineTotalSantim, MAX_QTY } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { Product, plainText } from '../catalogue/catalogue.models';
import { Offer } from '../offers/offer.models';
import { findOrderProblem } from '../offers/orderable';
import { locationView, Supplier, SupplierLocation } from '../suppliers/supplier.models';
import { Cart } from './cart.model';

const MAX_ITEMS = 100;

export interface Wanted {
  itemId: string;
  offerId: string;
  qty: number;
}
export const wantedItems = async (userId: string): Promise<Wanted[]> =>
  ((await Cart.findOne({ userId }))?.items ?? []).map((item) => ({
    itemId: String(item._id),
    offerId: String(item.offerId),
    qty: item.qtyMilli,
  }));

/** Shows the wanted goods at today's prices, one group for each branch. */
export async function showCart(
  deps: Deps,
  wanted: readonly Wanted[],
  session: ClientSession | null = null,
): Promise<CartView> {
  const offers = await Offer.find({ _id: { $in: wanted.map((item) => item.offerId) } }).session(session);
  const products = await Product.find({ _id: { $in: offers.map((offer) => offer.productId) } }).session(
    session,
  );
  const branches = await SupplierLocation.find({
    _id: { $in: offers.map((offer) => offer.locationId) },
  }).session(session);
  const suppliers = await Supplier.find({ _id: { $in: offers.map((offer) => offer.supplierId) } }).session(
    session,
  );

  const groups = new Map<string, CartGroup>();
  for (const { itemId, offerId, qty } of wanted) {
    const offer = offers.find((entry) => entry.id === offerId);
    const product = products.find((entry) => offer && entry._id.equals(offer.productId));
    const branch = branches.find((entry) => offer && entry._id.equals(offer.locationId));
    const supplier = suppliers.find((entry) => offer && entry._id.equals(offer.supplierId));
    if (!offer || !product || !branch || !supplier) continue;
    const problem = await findOrderProblem(deps, offerId, qty, session);
    const line: CartLine = {
      itemId,
      offerId,
      name: plainText(product.name),
      qty,
      unit: offer.sellingUnit,
      unitPrice: offer.priceSantim,
      lineTotal: lineTotalSantim(offer.priceSantim, qty),
      minQty: offer.minQtyMilli,
      stepQty: offer.stepQtyMilli,
      ...(problem ? { problem } : {}),
    };
    const { location } = locationView(branch);
    const group = groups.get(branch.id) ?? {
      locationId: branch.id,
      supplierId: supplier.id,
      supplierName: supplier.tradeName,
      locationName: branch.name,
      deliveryOffered: location.deliveryEnabled,
      hours: location.hours,
      lines: [],
      subtotal: 0,
    };
    group.lines.push(line);
    group.subtotal += line.lineTotal;
    groups.set(branch.id, group);
  }
  const list = [...groups.values()];
  return { groups: list, total: list.reduce((sum, group) => sum + group.subtotal, 0) };
}

export const getCart = async (deps: Deps, userId: string) => showCart(deps, await wantedItems(userId));

async function checkUnit(offerId: string, qty: number): Promise<void> {
  const offer = await Offer.findById(offerId);
  if (offer && !fitsUnit(offer.sellingUnit, qty)) throw invalidField('qty', 'does not fit the unit');
}

export async function addToCart(
  deps: Deps,
  userId: string,
  { offerId, qty }: { offerId: string; qty: number },
): Promise<CartView> {
  if ((await findOrderProblem(deps, offerId, qty)) === 'UNAVAILABLE') {
    throw new AppError('SUPPLIER_UNAVAILABLE');
  }
  await checkUnit(offerId, qty);
  const more = await Cart.updateOne(
    { userId, items: { $elemMatch: { offerId, qtyMilli: { $lte: MAX_QTY - qty } } } },
    { $inc: { 'items.$.qtyMilli': qty } },
  );
  if (more.matchedCount === 0) {
    // The filter also protects against the same offer being added twice at the same moment.
    const free = {
      userId,
      'items.offerId': { $ne: offerId },
      [`items.${MAX_ITEMS - 1}`]: { $exists: false },
    };
    await Cart.updateOne(free, { $push: { items: { offerId, qtyMilli: qty } } }, { upsert: true }).catch(
      (error: unknown) => {
        throw isDuplicateKey(error, 'userId') ? invalidField('qty', 'the cart is full') : error;
      },
    );
  }
  return getCart(deps, userId);
}

export async function changeCartItem(
  deps: Deps,
  userId: string,
  itemId: string,
  qty: number,
): Promise<CartView> {
  const item = (await wantedItems(userId)).find((entry) => entry.itemId === itemId);
  if (!item) throw new AppError('NOT_FOUND');
  await checkUnit(item.offerId, qty);
  await Cart.updateOne({ userId, 'items._id': itemId }, { $set: { 'items.$.qtyMilli': qty } });
  return getCart(deps, userId);
}

export async function removeCartItem(deps: Deps, userId: string, itemId: string): Promise<CartView> {
  const removed = await Cart.updateOne(
    { userId, 'items._id': itemId },
    { $pull: { items: { _id: itemId } } },
  );
  if (removed.matchedCount !== 1) throw new AppError('NOT_FOUND');
  return getCart(deps, userId);
}
