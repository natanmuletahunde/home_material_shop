import { STOCK_MODES, UNITS } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const id = { type: Types.ObjectId, required: true } as const;
const number = { type: Number, required: true } as const;

const offerSchema = new Schema(
  {
    productId: id,
    supplierId: id,
    locationId: id,
    sellingUnit: { type: String, enum: [...UNITS], required: true },
    comparisonFactorMilli: number,
    priceSantim: number,
    vatRateBp: { type: Number, enum: [0, 1500], required: true },
    priceConfirmedAt: { type: Date, required: true },
    /** From this moment on the price cannot be ordered (FR-CAT-06). */
    priceValidUntil: { type: Date, required: true },
    minQtyMilli: number,
    stepQtyMilli: number,
    weightGramsPerUnit: number,
    volumeLitresPerUnit: number,
    stockMode: { type: String, enum: [...STOCK_MODES], required: true },
    active: { type: Boolean, required: true, default: true },
    hiddenByAdmin: { type: Boolean, required: true, default: false },
    hiddenReason: { type: String },
  },
  { ...STRICT, collection: 'offers', timestamps: true },
);
offerSchema.index({ productId: 1, locationId: 1, sellingUnit: 1 }, { unique: true });
offerSchema.index({ productId: 1, active: 1, priceValidUntil: 1 });
offerSchema.index({ locationId: 1 });
offerSchema.index({ supplierId: 1, _id: -1 });
export type OfferDocument = HydratedDocument<InferSchemaType<typeof offerSchema>>;
export const Offer = model('Offer', offerSchema);

/** One entry for each new price or tax rate. Entries are only ever added (FR-CAT-08). */
const priceHistorySchema = new Schema(
  {
    offerId: id,
    priceSantim: number,
    vatRateBp: number,
    changedBy: id,
    at: { type: Date, required: true },
  },
  { ...STRICT, collection: 'priceHistory', versionKey: false },
);
priceHistorySchema.index({ offerId: 1, at: 1 });
export const PriceHistory = model('PriceHistory', priceHistorySchema);
