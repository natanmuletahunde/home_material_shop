import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type PaymentView,
  REFUND_STATUSES,
  UPLOAD_TYPES,
} from '@hm/shared';
import {
  type ClientSession,
  type HydratedDocument,
  type InferSchemaType,
  model,
  Schema,
  Types,
} from 'mongoose';
import type { Deps } from '../../platform/http';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const id = { type: Types.ObjectId, required: true } as const;
const text = { type: String, required: true } as const;
const amount = { type: Number, required: true, min: 1 } as const;
const person = {
  type: new Schema({ userId: id, role: text, at: { type: Date, required: true } }, PART),
} as const;

/** What was paid on delivery. The amount still due is never stored here; it follows from these records. */
const paymentSchema = new Schema(
  {
    supplierOrderId: id,
    customerId: id,
    supplierId: id,
    method: { type: String, enum: [...PAYMENT_METHODS], required: true },
    amountSantim: amount,
    reference: { type: String },
    status: { type: String, enum: [...PAYMENT_STATUSES], required: true },
    flags: { type: [{ type: String, enum: ['OVER_CASH_LIMIT'] }], required: true },
    /** Business day in Addis Ababa, for the daily cash limit. */
    day: text,
    recordedBy: { ...person, required: true },
    confirmedBy: person,
    note: { type: String },
    /** From the Idempotency-Key or the driver's event. */
    clientKey: text,
    /** Approved refunds. Raised by one conditional update, so refunds never exceed the payment. */
    refundedSantim: { type: Number, required: true, min: 0, default: 0 },
  },
  { ...STRICT, collection: 'payments', timestamps: true },
);
paymentSchema.index({ supplierOrderId: 1, clientKey: 1 }, { unique: true });
/** A voided record frees its reference, so that a mistake can be corrected. */
paymentSchema.index(
  { method: 1, reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      reference: { $exists: true },
      status: { $in: ['RECORDED', 'CONFIRMED', 'DISPUTED'] },
    },
  },
);
paymentSchema.index({ status: 1, 'recordedBy.at': 1 });
paymentSchema.index({ customerId: 1, supplierId: 1, day: 1 });
export type PaymentDocument = HydratedDocument<InferSchemaType<typeof paymentSchema>>;
export const Payment = model('Payment', paymentSchema);

export const paymentView = (payment: PaymentDocument): PaymentView => ({
  id: payment.id,
  supplierOrderId: String(payment.supplierOrderId),
  payment: {
    amount: payment.amountSantim,
    method: payment.method,
    ...(payment.reference ? { reference: payment.reference } : {}),
  },
  status: payment.status,
  flags: payment.flags.map(() => 'OVER_CASH_LIMIT' as const),
  recordedAt: payment.recordedBy.at.toISOString(),
});

const refundSchema = new Schema(
  {
    paymentId: id,
    supplierOrderId: id,
    orderNumber: text,
    customerId: id,
    supplierId: id,
    complaintId: { type: Types.ObjectId },
    amountSantim: amount,
    reason: text,
    status: { type: String, enum: [...REFUND_STATUSES], required: true },
    dueAt: { type: Date },
    reference: { type: String },
    proof: {
      type: new Schema(
        { storageKey: text, contentType: { type: String, enum: [...UPLOAD_TYPES], required: true } },
        PART,
      ),
    },
    paidAt: { type: Date },
    clientKey: { type: String },
  },
  { ...STRICT, collection: 'refunds', timestamps: true },
);
refundSchema.index({ paymentId: 1 });
refundSchema.index({ status: 1, dueAt: 1 });
refundSchema.index({ supplierId: 1, _id: -1 });
refundSchema.index({ customerId: 1, _id: -1 });
refundSchema.index(
  { supplierId: 1, reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $exists: true } } },
);
refundSchema.index(
  { clientKey: 1 },
  { unique: true, partialFilterExpression: { clientKey: { $exists: true } } },
);
export type RefundDocument = HydratedDocument<InferSchemaType<typeof refundSchema>>;
export const Refund = model('Refund', refundSchema);

export const overdueRefunds = (now: Date) => ({ status: 'APPROVED' as const, dueAt: { $lt: now } });
export const hasOverdueRefund = async (deps: Deps, supplierId: string, session: ClientSession | null) =>
  Boolean(await Refund.exists({ supplierId, ...overdueRefunds(deps.now()) }).session(session));
