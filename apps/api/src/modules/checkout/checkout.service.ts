import { createHash } from 'node:crypto';
import { addisDay, type OrderView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { Cart } from '../cart/cart.model';
import { reserveStock } from '../inventory/stock.service';
import { notify, shopUsers } from '../notifications/notification.service';
import { planCash } from '../orders/cash';
import { Counter, Order, type OrderDocument, SupplierOrder } from '../orders/order.models';
import { orderView } from '../orders/order.view';
import { getSettings } from '../settings/settings.service';
import { buildQuote, findDistances, type OrderPart, type QuoteInput } from './quote';

/** Readable numbers such as HM-261228-00042. Taken before the transaction, so gaps are possible. */
async function nextNumber(deps: Deps): Promise<string> {
  const day = addisDay(deps.now()).replaceAll('-', '').slice(2);
  const counter = await Counter.findOneAndUpdate(
    { _id: `order:${day}` },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return `HM-${day}-${String(counter?.value ?? 1).padStart(5, '0')}`;
}

/** The parts of one order are called A, B, C and so on. */
const partNumber = (number: string, index: number) => `${number}-${String.fromCharCode(65 + index)}`;

async function savePart(
  deps: Deps,
  actor: Actor,
  order: OrderDocument,
  part: OrderPart,
  index: number,
  session: ClientSession,
): Promise<void> {
  const { cashLimit } = await getSettings(session);
  const customerId = String(order.customerId);
  const [created] = await SupplierOrder.create(
    [
      {
        orderId: order._id,
        number: partNumber(order.number, index),
        customerId,
        supplierId: part.supplierId,
        supplierName: part.supplierName,
        locationId: part.locationId,
        items: part.lines.map((line) => ({
          offerId: line.offerId,
          productId: line.productId,
          name: line.name,
          unit: line.unit,
          qtyMilli: line.qty,
          unitPriceSantim: line.unitPrice,
          vatRateBp: line.vatRateBp,
          lineTotalSantim: line.lineTotal,
          priceConfirmedAt: line.confirmedAt,
          counted: line.counted,
          nonCash: line.nonCash,
        })),
        delivery: {
          method: part.method,
          vehicleClass: part.truck?.vehicleClass,
          trips: part.truck?.trips ?? 0,
          distanceKm: part.distance?.km,
          isEstimate: part.distance?.isEstimate ?? false,
          feeSantim: part.truck?.fee ?? 0,
          windowStart: part.window.start,
          windowEnd: part.window.end,
        },
        totals: { itemsSantim: part.items, vatSantim: part.vat, totalSantim: part.total },
        payment: { method: part.paymentMethod, cashSantim: part.plannedCash, cashDay: part.cashDay },
        status: 'PENDING_SUPPLIER',
        version: 0,
        respondBy: part.respondBy,
        history: [{ to: 'PENDING_SUPPLIER', actorId: actor.userId, role: actor.role.role, at: deps.now() }],
      },
    ],
    { session },
  );
  if (!created) throw new Error('Order was not created');
  for (const line of part.lines) {
    const reservation = { offerId: line.offerId, supplierOrderId: created.id, actorId: actor.userId };
    await reserveStock(deps, session, reservation, line.qty);
  }
  const day = { customerId, supplierId: part.supplierId, day: part.cashDay };
  await planCash(day, part.plannedCash, cashLimit, session);
  await notify(deps, session, await shopUsers(part.supplierId, part.locationId, session), 'newOrder', {
    params: { number: created.number },
    link: `supplier-order/${created.id}`,
    sms: true,
  });
}

export interface PlaceOrder extends QuoteInput {
  customerId: string;
  /** From the Idempotency-Key header. */
  key: string;
  /** What the customer agreed to. Missing when a support agent orders without a quote. */
  quoteHash?: string | undefined;
  placedBy?: string;
}

/** Everything or nothing: if one item is gone or one shop refuses, no order is created. */
export async function placeOrder(deps: Deps, actor: Actor, input: PlaceOrder): Promise<OrderView> {
  const { customerId, key, address, groups, quoteHash, placedBy } = input;
  const requestHash = createHash('sha256')
    .update(JSON.stringify([groups, quoteHash ?? null, placedBy ? input.wanted : null]))
    .digest('hex');
  const earlier = async (): Promise<OrderView | null> => {
    const order = await Order.findOne({ customerId, checkoutKey: key });
    if (!order) return null;
    if (order.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_MISMATCH');
    return orderView(deps, order, placedBy ? 'staff' : 'customer');
  };
  const done = await earlier();
  if (done) return done;

  const distances = await findDistances(deps, input);
  const number = await nextNumber(deps);
  const work = inTransaction(async (session) => {
    const { parts, view } = await buildQuote(deps, input, distances, session);
    if (quoteHash && view.quoteHash !== quoteHash) {
      throw new AppError('QUOTE_CHANGED', { details: { quote: view } });
    }
    const [order] = await Order.create(
      [
        {
          number,
          customerId,
          checkoutKey: key,
          requestHash,
          address,
          totalSantim: view.total,
          status: 'AWAITING_CONFIRMATION',
          placedBy,
        },
      ],
      { session },
    );
    if (!order) throw new Error('Order was not created');
    // In a fixed sequence, so that two checkouts with the same goods do not block each other.
    const sorted = parts.map((part, index) => ({ part, index }));
    sorted.sort((a, b) => (a.part.locationId < b.part.locationId ? -1 : 1));
    for (const { part, index } of sorted) await savePart(deps, actor, order, part, index, session);
    if (!placedBy) {
      const ordered = parts.flatMap((part) => part.lines.map((line) => line.offerId));
      await Cart.updateOne(
        { userId: customerId },
        { $pull: { items: { offerId: { $in: ordered } } } },
        { session },
      );
    }
    return order.id as string;
  });
  const orderId = await work.catch(async (error: unknown) => {
    // The same request arrived twice at the same moment. Now the first one is finished.
    if (isDuplicateKey(error, 'checkoutKey')) return null;
    // The first one also emptied the cart or took the last goods, which the second one stumbles over.
    if (await earlier()) return null;
    throw error;
  });
  if (!orderId) {
    const first = await earlier();
    if (!first) throw new AppError('INTERNAL');
    return first;
  }
  const order = await Order.findById(orderId);
  if (!order) throw new Error('Order was not found');
  return orderView(deps, order, placedBy ? 'staff' : 'customer');
}
