import { z } from 'zod';
import type { Language } from './i18n';
import { UNITS, type Unit } from './units';

export const PRODUCT_STATUSES = ['ACTIVE', 'PROPOSED', 'RETIRED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const STOCK_MODES = ['COUNTED', 'CONFIRM_ON_ORDER'] as const;
export type StockMode = (typeof STOCK_MODES)[number];
export const STOCK_CHANGES = ['OPENING', 'ADJUST', 'RESERVE', 'RELEASE', 'DISPATCH', 'RETURN'] as const;
export type StockChangeType = (typeof STOCK_CHANGES)[number];
export const OFFER_STATES = ['VALID', 'EXPIRING', 'EXPIRED', 'INACTIVE'] as const;
export type OfferState = (typeof OFFER_STATES)[number];

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const wholeNumber = (min: number, max: number) => z.number().int().min(min).max(max);
const idSchema = z.string().regex(/^[0-9a-f]{24}$/);
const unitSchema = z.enum(UNITS);
/** Largest quantity or stock, in thousandths. */
export const MAX_QTY = 1_000_000_000;
const qty = wholeNumber(1, MAX_QTY);
const qtyOrNone = wholeNumber(0, MAX_QTY);
const price = wholeNumber(1, 10_000_000_000);
const vatRate = z.union([z.literal(0), z.literal(1500)]);

export const localTextSchema = z.strictObject({
  en: text(1, 300),
  am: text(1, 300),
  om: text(1, 300).optional(),
});
export type LocalText = z.output<typeof localTextSchema>;
export const localText = (value: LocalText, language: Language): string => value[language];

export const categoryInputSchema = z.strictObject({
  name: localTextSchema,
  parentId: idSchema.optional(),
  comparisonUnit: unitSchema.refine((unit): boolean => unit !== 'TRUCKLOAD' && unit !== 'ROLL', {
    message: 'has no fixed size, so prices could not be compared',
  }),
  /** The units shops may sell in, the usual one first. */
  sellingUnits: z
    .array(unitSchema)
    .min(1)
    .max(UNITS.length)
    .refine((units) => new Set(units).size === units.length, 'each unit only once'),
  priceValidHours: wholeNumber(1, 720),
  nonCashOnly: z.boolean(),
  /** The trade licence of the seller must mention at least one of these (VER-03). */
  requiredLicence: z.array(text(1, 60)).max(10).optional(),
  sortOrder: wholeNumber(0, 10_000),
  active: z.boolean(),
});
export type CategoryInput = z.output<typeof categoryInputSchema>;

export const productInputSchema = z.strictObject({
  categoryId: idSchema,
  name: localTextSchema,
  description: localTextSchema.optional(),
  brand: text(1, 80).optional(),
  attributes: z
    .record(text(1, 40), z.union([text(1, 100), z.number(), z.boolean()]))
    .refine((attributes) => Object.keys(attributes).length <= 20, 'at most 20'),
  searchWords: z.array(text(1, 60)).max(30).optional(),
  imageUploadIds: z.array(idSchema).max(6).optional(),
});
export type ProductInput = z.output<typeof productInputSchema>;

export const productDecisionSchema = z
  .strictObject({
    decision: z.enum(['APPROVE', 'REJECT', 'MERGE']),
    mergeIntoId: idSchema.optional(),
    reason: text(1, 500).optional(),
  })
  .refine((value) => value.decision !== 'REJECT' || value.reason, {
    path: ['reason'],
    message: 'is required for this decision',
  })
  .refine((value) => (value.decision === 'MERGE') === Boolean(value.mergeIntoId), {
    path: ['mergeIntoId'],
    message: 'is required for merging, and only then',
  });
export type ProductDecision = z.output<typeof productDecisionSchema>;

const offerTerms = {
  comparisonFactor: qty,
  /** Whole santim for one selling unit, including VAT when it applies. */
  price,
  vatRateBp: vatRate,
  minQty: qty,
  stepQty: qty,
  weightGramsPerUnit: wholeNumber(1, 60_000_000),
  volumeLitresPerUnit: wholeNumber(0, 60_000),
  stockMode: z.enum(STOCK_MODES),
};
export const offerInputSchema = z.strictObject({
  productId: idSchema,
  locationId: idSchema,
  unit: unitSchema,
  ...offerTerms,
  openingStock: qtyOrNone.optional(),
  lowStock: qtyOrNone.optional(),
});
export type OfferInput = z.output<typeof offerInputSchema>;

/** Item, branch and unit cannot change: another unit is another offer. */
export const offerPatchSchema = z
  .strictObject({ ...offerTerms, lowStock: qtyOrNone, active: z.boolean() })
  .partial();
export type OfferPatch = z.output<typeof offerPatchSchema>;

export const confirmPricesSchema = z.strictObject({
  locationId: idSchema,
  offerIds: z.array(idSchema).min(1).max(500).optional(),
});
export type ConfirmPrices = z.output<typeof confirmPricesSchema>;
export const hideInputSchema = z.strictObject({ hidden: z.boolean(), reason: text(2, 500) });
export type HideInput = z.output<typeof hideInputSchema>;

export const stockAdjustSchema = z.strictObject({
  onHandDelta: wholeNumber(-MAX_QTY, MAX_QTY).refine((delta) => delta !== 0, 'must not be 0'),
  reason: text(2, 200),
});
export type StockAdjust = z.output<typeof stockAdjustSchema>;

export interface CategoryView {
  id: string;
  slug: string;
  category: CategoryInput;
}
export interface ProductView {
  id: string;
  product: ProductInput;
  status: ProductStatus;
  imageUrls: string[];
  /** Why a proposal was not accepted. */
  reason?: string;
  mergedIntoId?: string;
}
export interface StockCount {
  onHand: number;
  reserved: number;
  available: number;
  /** 0 means no alert. */
  lowStock: number;
}
export interface OfferView {
  id: string;
  offer: OfferInput;
  productName: LocalText;
  comparisonUnit: Unit;
  confirmedAt: string;
  validUntil: string;
  active: boolean;
  hidden: boolean;
  hiddenReason?: string;
  /** Missing when the shop confirms stock on each order instead of counting. */
  stock?: StockCount;
}
export interface ConfirmResult {
  confirmed: number;
  validUntilEarliest?: string;
}
export interface StockView {
  offerId: string;
  productName: LocalText;
  unit: Unit;
  count: StockCount;
}
export interface StockChangeView {
  id: string;
  type: StockChangeType;
  onHandDelta: number;
  reservedDelta: number;
  reason?: string;
  byName?: string;
  at: string;
}
export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

/** From this moment on, a shop is told that a price is about to expire. */
export const EXPIRING_MS = 6 * 60 * 60 * 1000;

export function offerState(offer: Pick<OfferView, 'active' | 'validUntil'>, now: Date): OfferState {
  if (!offer.active) return 'INACTIVE';
  const left = Date.parse(offer.validUntil) - now.getTime();
  if (left <= 0) return 'EXPIRED';
  return left <= EXPIRING_MS ? 'EXPIRING' : 'VALID';
}

export const isLowStock = (count: StockCount): boolean =>
  count.lowStock > 0 && count.available <= count.lowStock;
