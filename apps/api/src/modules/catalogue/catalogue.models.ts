import {
  type CategoryInput,
  type CategoryView,
  type LocalText,
  PRODUCT_STATUSES,
  type ProductInput,
  UNITS,
  UPLOAD_TYPES,
} from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const text = { type: String, required: true } as const;
const number = { type: Number, required: true } as const;
const flag = { type: Boolean, required: true } as const;
const unit = { type: String, enum: [...UNITS], required: true } as const;
const localTextSchema = new Schema({ en: text, am: text, om: { type: String } }, PART);

const categorySchema = new Schema(
  {
    slug: text,
    name: { type: localTextSchema, required: true },
    parentId: { type: Types.ObjectId },
    comparisonUnit: unit,
    sellingUnits: { type: [unit], required: true },
    priceValidHours: number,
    nonCashOnly: flag,
    requiredLicence: { type: [String], required: true },
    sortOrder: number,
    active: flag,
  },
  { ...STRICT, collection: 'categories', timestamps: true },
);
categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ parentId: 1, sortOrder: 1 });
export type CategoryDocument = HydratedDocument<InferSchemaType<typeof categorySchema>>;
export const Category = model('Category', categorySchema);

export function plainText(value: { en: string; am: string; om?: string | null }): LocalText {
  return { en: value.en, am: value.am, ...(value.om ? { om: value.om } : {}) };
}

export function categoryView(category: CategoryDocument): CategoryView {
  const input: CategoryInput = {
    name: plainText(category.name),
    comparisonUnit: category.comparisonUnit,
    sellingUnits: [...category.sellingUnits],
    priceValidHours: category.priceValidHours,
    nonCashOnly: category.nonCashOnly,
    sortOrder: category.sortOrder,
    active: category.active,
    ...(category.parentId ? { parentId: String(category.parentId) } : {}),
    ...(category.requiredLicence.length > 0 ? { requiredLicence: [...category.requiredLicence] } : {}),
  };
  return { id: category.id, slug: category.slug, category: input };
}

const productSchema = new Schema(
  {
    categoryId: { type: Types.ObjectId, required: true },
    name: { type: localTextSchema, required: true },
    description: { type: localTextSchema },
    brand: { type: String },
    attributes: { type: Schema.Types.Mixed, required: true },
    searchWords: { type: [String], required: true },
    images: {
      type: [
        new Schema(
          {
            uploadId: { type: Types.ObjectId, required: true },
            storageKey: text,
            contentType: { type: String, enum: [...UPLOAD_TYPES], required: true },
          },
          PART,
        ),
      ],
      required: true,
    },
    /** Calculated from the names, the brand and the search words. */
    searchTokens: { type: [String], required: true },
    /** Name and brand in one spelling, so the same item is not added twice. */
    nameKey: text,
    status: { type: String, enum: [...PRODUCT_STATUSES], required: true },
    proposedBySupplierId: { type: Types.ObjectId },
    decisionReason: { type: String },
    mergedIntoId: { type: Types.ObjectId },
  },
  // Without minimize, empty attributes would disappear.
  { ...STRICT, collection: 'products', timestamps: true, minimize: false },
);
productSchema.index({ searchTokens: 1 });
productSchema.index({ categoryId: 1, status: 1 });
productSchema.index({ proposedBySupplierId: 1 }, { sparse: true });
productSchema.index(
  { categoryId: 1, nameKey: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['ACTIVE', 'PROPOSED'] } } },
);
export type ProductDocument = HydratedDocument<InferSchemaType<typeof productSchema>>;
export const Product = model('Product', productSchema);

export function productInput(product: ProductDocument): ProductInput {
  return {
    categoryId: String(product.categoryId),
    name: plainText(product.name),
    attributes: { ...(product.attributes as ProductInput['attributes']) },
    ...(product.description ? { description: plainText(product.description) } : {}),
    ...(product.brand ? { brand: product.brand } : {}),
    ...(product.searchWords.length > 0 ? { searchWords: [...product.searchWords] } : {}),
    ...(product.images.length > 0
      ? { imageUploadIds: product.images.map((image) => String(image.uploadId)) }
      : {}),
  };
}
