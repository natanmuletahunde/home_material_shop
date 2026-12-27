import { isQtyAllowed, licenceIsValid } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import type { Deps } from '../../platform/http';
import { Category, Product } from '../catalogue/catalogue.models';
import { Inventory } from '../inventory/inventory.models';
import { Supplier, SupplierLocation } from '../suppliers/supplier.models';
import { Offer } from './offer.models';
import { licenceCovers } from './offer.service';

export type OrderProblem = 'UNAVAILABLE' | 'PRICE_EXPIRED' | 'BELOW_MINIMUM' | 'OUT_OF_STOCK';

/**
 * The one place that decides whether an offer can be ordered (business logic, section 2). The cart,
 * the quote and the checkout all ask here. Null means yes.
 */
export async function findOrderProblem(
  deps: Deps,
  offerId: string,
  qtyMilli: number,
  session: ClientSession | null = null,
): Promise<OrderProblem | null> {
  const offer = await Offer.findById(offerId).session(session);
  if (!offer?.active || offer.hiddenByAdmin) return 'UNAVAILABLE';
  const now = deps.now();
  const supplier = await Supplier.findOne({ _id: offer.supplierId, status: 'APPROVED' }).session(session);
  if (!supplier || !licenceIsValid(supplier.licence.expiresAt, now)) return 'UNAVAILABLE';
  const branch = await SupplierLocation.exists({ _id: offer.locationId, visible: true }).session(session);
  const product = await Product.findOne({ _id: offer.productId, status: 'ACTIVE' }).session(session);
  const category = product && (await Category.findById(product.categoryId).session(session));
  // The licence may have changed since the offer was made.
  if (!branch || !category?.active || !licenceCovers(supplier, category)) return 'UNAVAILABLE';

  if (offer.priceValidUntil <= now) return 'PRICE_EXPIRED';
  if (!isQtyAllowed(qtyMilli, offer.minQtyMilli, offer.stepQtyMilli)) return 'BELOW_MINIMUM';
  if (offer.stockMode === 'CONFIRM_ON_ORDER') return null;
  const stock = await Inventory.findOne({ offerId }).session(session);
  return stock && stock.onHandMilli - stock.reservedMilli >= qtyMilli ? null : 'OUT_OF_STOCK';
}
