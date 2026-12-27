import { type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

/** No prices are stored: the cart always shows the current ones. */
const schema = new Schema(
  {
    userId: { type: Types.ObjectId, required: true },
    items: {
      type: [
        new Schema(
          {
            offerId: { type: Types.ObjectId, required: true },
            qtyMilli: { type: Number, required: true, min: 1 },
          },
          STRICT,
        ),
      ],
      required: true,
    },
  },
  { ...STRICT, collection: 'carts', timestamps: true },
);
schema.index({ userId: 1 }, { unique: true });
export type CartRecord = InferSchemaType<typeof schema>;
export const Cart = model('Cart', schema);
