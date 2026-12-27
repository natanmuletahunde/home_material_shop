import { DELIVERY_STATUSES, FAIL_REASONS, UPLOAD_TYPES } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const id = { type: Types.ObjectId, required: true } as const;
const text = { type: String, required: true } as const;
const number = { type: Number, required: true } as const;
const date = { type: Date, required: true } as const;
const photos = {
  type: [
    new Schema(
      { storageKey: text, contentType: { type: String, enum: [...UPLOAD_TYPES], required: true } },
      PART,
    ),
  ],
  required: true,
} as const;

export const MAX_CODE_ATTEMPTS = 5;

/** One try to deliver a supplier order. A failed one stays on record, and the next try gets a new one. */
const schema = new Schema(
  {
    supplierOrderId: id,
    supplierId: id,
    attempt: number,
    driverId: id,
    vehicleId: id,
    status: { type: String, enum: [...DELIVERY_STATUSES], required: true, default: 'ASSIGNED' },
    /** The code itself is calculated and never stored. */
    codeAttempts: { type: Number, required: true, default: 0 },
    proof: {
      type: new Schema(
        {
          type: { type: String, enum: ['CODE', 'PHOTO'], required: true },
          photos,
          recipientName: { type: String },
          reason: { type: String },
          /** The driver typed a code without a connection, and it turned out to be wrong. */
          wrongCode: { type: Boolean, required: true, default: false },
        },
        PART,
      ),
    },
    events: {
      type: [
        new Schema(
          {
            clientEventId: text,
            status: { type: String, enum: [...DELIVERY_STATUSES], required: true },
            /** By the clock of the phone, which can be wrong. */
            happenedAt: date,
            receivedAt: date,
            pin: { type: new Schema({ lat: number, lng: number }, PART) },
          },
          PART,
        ),
      ],
      required: true,
    },
    failure: {
      type: new Schema(
        { reason: { type: String, enum: [...FAIL_REASONS], required: true }, note: { type: String }, photos },
        PART,
      ),
    },
  },
  { ...STRICT, collection: 'deliveries', timestamps: true },
);
schema.index({ supplierOrderId: 1, attempt: 1 }, { unique: true });
schema.index({ driverId: 1, status: 1, _id: -1 });
schema.index({ status: 1, _id: -1 });
schema.index({ vehicleId: 1, status: 1 });
export type DeliveryDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export const Delivery = model('Delivery', schema);

export const OPEN_DELIVERY = { $in: ['ASSIGNED', 'LOADED', 'ON_THE_WAY', 'ARRIVED'] as const };
/** The newest try. Older ones have failed. */
export const latestDelivery = (supplierOrderId: string | Types.ObjectId) =>
  Delivery.findOne({ supplierOrderId }).sort({ attempt: -1 });
