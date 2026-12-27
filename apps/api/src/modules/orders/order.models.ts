import {
  DELIVERY_METHODS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  SUPPLIER_ORDER_STATUSES,
  UNITS,
  VEHICLE_CLASSES,
} from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';
import { addressSchema } from '../addresses/address.model';

const PART = { ...STRICT, _id: false } as const;
const id = { type: Types.ObjectId, required: true } as const;
const text = { type: String, required: true } as const;
const amount = { type: Number, required: true, min: 0 } as const;
const date = { type: Date, required: true } as const;
const flag = { type: Boolean, required: true, default: false } as const;

const orderSchema = new Schema(
  {
    number: text,
    customerId: id,
    /** From the Idempotency-Key, so that one checkout can never create two orders. */
    checkoutKey: text,
    /** Fingerprint of the request, to notice a key used for something else. */
    requestHash: text,
    address: { type: addressSchema },
    totalSantim: amount,
    status: { type: String, enum: [...ORDER_STATUSES], required: true },
    /** The support agent, when the customer ordered by phone. */
    placedBy: { type: Types.ObjectId },
  },
  { ...STRICT, collection: 'orders', timestamps: true },
);
orderSchema.index({ number: 1 }, { unique: true });
orderSchema.index({ customerId: 1, checkoutKey: 1 }, { unique: true });
orderSchema.index({ customerId: 1, _id: -1 });
orderSchema.index({ status: 1, _id: -1 });
export type OrderDocument = HydratedDocument<InferSchemaType<typeof orderSchema>>;
export const Order = model('Order', orderSchema);

/** A full copy of what was agreed, so later price changes do not touch it (FR-ORD-02). */
const itemSchema = new Schema(
  {
    offerId: id,
    productId: id,
    name: { type: new Schema({ en: text, am: text, om: { type: String } }, PART), required: true },
    unit: { type: String, enum: [...UNITS], required: true },
    qtyMilli: amount,
    unitPriceSantim: amount,
    vatRateBp: amount,
    lineTotalSantim: amount,
    priceConfirmedAt: date,
    /** False when the shop checks its stock for each order. */
    counted: flag,
    /** Goods of this kind may not be paid in cash. */
    nonCash: flag,
    deliveredQtyMilli: { type: Number, min: 0 },
  },
  PART,
);
const status = { type: String, enum: [...SUPPLIER_ORDER_STATUSES] } as const;
const supplierOrderSchema = new Schema(
  {
    orderId: id,
    number: text,
    customerId: id,
    supplierId: id,
    supplierName: text,
    locationId: id,
    items: { type: [itemSchema], required: true },
    delivery: {
      type: new Schema(
        {
          method: { type: String, enum: [...DELIVERY_METHODS], required: true },
          vehicleClass: { type: String, enum: [...VEHICLE_CLASSES] },
          trips: amount,
          distanceKm: { type: Number, min: 0 },
          isEstimate: flag,
          feeSantim: amount,
          windowStart: date,
          windowEnd: date,
        },
        PART,
      ),
      required: true,
    },
    totals: {
      type: new Schema({ itemsSantim: amount, vatSantim: amount, totalSantim: amount }, PART),
      required: true,
    },
    payment: {
      type: new Schema(
        {
          method: { type: String, enum: [...PAYMENT_METHODS], required: true },
          /** Planned cash, counted for the customer, the supplier and this day. */
          cashSantim: amount,
          cashDay: text,
        },
        PART,
      ),
      required: true,
    },
    status: { ...status, required: true },
    /** Raised by every change. A change must name the version its author saw. */
    version: amount,
    /** Counts how often the goods were reserved. */
    round: { type: Number, required: true, default: 1 },
    respondBy: date,
    revision: {
      type: new Schema(
        {
          items: {
            type: [new Schema({ offerId: id, qtyMilli: amount, unitPriceSantim: amount }, PART)],
            required: true,
          },
          feeSantim: amount,
          reason: text,
          answerBy: date,
        },
        PART,
      ),
    },
    history: {
      type: [
        new Schema(
          {
            from: status,
            to: { ...status, required: true },
            actorId: { type: Types.ObjectId },
            role: text,
            reason: { type: String },
            at: date,
          },
          PART,
        ),
      ],
      required: true,
    },
    disputed: flag,
    cancelRequest: { type: new Schema({ reason: text, requestedAt: date }, PART) },
    /** Known once the goods were counted, or when a refused delivery still costs the fee. */
    amountDueSantim: { type: Number, min: 0 },
    /** Confirmed payments only. */
    paidSantim: { ...amount, default: 0 },
    needsCustomerConfirmation: flag,
    reviewed: flag,
    deliveredAt: { type: Date },
    completedAt: { type: Date },
  },
  { ...STRICT, collection: 'supplierOrders', timestamps: true },
);
supplierOrderSchema.index({ number: 1 }, { unique: true });
supplierOrderSchema.index({ orderId: 1 });
supplierOrderSchema.index({ locationId: 1, status: 1, _id: -1 });
supplierOrderSchema.index({ supplierId: 1, _id: -1 });
supplierOrderSchema.index({ status: 1, respondBy: 1 });
supplierOrderSchema.index({ customerId: 1, _id: -1 });
export type SupplierOrderDocument = HydratedDocument<InferSchemaType<typeof supplierOrderSchema>>;
export const SupplierOrder = model('SupplierOrder', supplierOrderSchema);

/** Planned cash for one customer, supplier and delivery day (D-03). */
const cashSchema = new Schema(
  { customerId: id, supplierId: id, day: text, totalSantim: amount },
  { ...STRICT, collection: 'cashDailyTotals', timestamps: true },
);
cashSchema.index({ customerId: 1, supplierId: 1, day: 1 }, { unique: true });
export const CashDailyTotal = model('CashDailyTotal', cashSchema);

const counterSchema = new Schema(
  { _id: { type: String, required: true }, value: { type: Number, required: true } },
  { ...STRICT, collection: 'counters', versionKey: false },
);
export const Counter = model('Counter', counterSchema);
