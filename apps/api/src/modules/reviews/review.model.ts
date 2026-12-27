import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const id = { type: Types.ObjectId, required: true } as const;
const schema = new Schema(
  {
    supplierOrderId: id,
    supplierId: id,
    customerId: id,
    rating: { type: Number, required: true, min: 1, max: 5 },
    text: { type: String },
    reply: { type: String },
    hidden: { type: Boolean, required: true, default: false },
  },
  { ...STRICT, collection: 'reviews', timestamps: true },
);
schema.index({ supplierOrderId: 1 }, { unique: true });
schema.index({ supplierId: 1, hidden: 1, _id: -1 });
export type ReviewDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export const Review = model('Review', schema);
