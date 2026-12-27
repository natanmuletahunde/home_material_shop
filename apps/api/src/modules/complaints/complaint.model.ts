import { COMPLAINT_STATUSES, COMPLAINT_TYPES, OUTCOMES, UPLOAD_TYPES } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const id = { type: Types.ObjectId, required: true } as const;
const text = { type: String, required: true } as const;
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

const schema = new Schema(
  {
    supplierOrderId: id,
    orderNumber: text,
    customerId: id,
    supplierId: id,
    supplierName: text,
    locationId: id,
    type: { type: String, enum: [...COMPLAINT_TYPES], required: true },
    status: { type: String, enum: [...COMPLAINT_STATUSES], required: true },
    /** The first message is the complaint itself. */
    messages: {
      type: [new Schema({ userId: { type: Types.ObjectId }, role: text, text, photos, at: date }, PART)],
      required: true,
    },
    answerBy: date,
    decision: {
      type: new Schema(
        {
          outcome: { type: String, enum: [...OUTCOMES], required: true },
          reason: text,
          adminId: id,
          at: date,
        },
        PART,
      ),
    },
  },
  { ...STRICT, collection: 'complaints', timestamps: true },
);
schema.index({ supplierOrderId: 1 });
schema.index({ status: 1, answerBy: 1 });
schema.index({ customerId: 1, _id: -1 });
schema.index({ supplierId: 1, _id: -1 });
export type ComplaintDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export const Complaint = model('Complaint', schema);
