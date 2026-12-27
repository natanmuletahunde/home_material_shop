import {
  type CategoryInput,
  fitsUnit,
  fixedFactor,
  fixedVolumeLitres,
  fixedWeightGrams,
  formatQty,
  type OfferView,
  offerInputSchema,
  packProblems,
  parseBirr,
  parseQty,
  productInputSchema,
  STOCK_MODES,
  stockAdjustSchema,
  UNITS,
  type Unit,
} from '@hm/shared';
import { z } from 'zod';

/** As in the supplier forms: what was typed is turned into the input of the API, then checked by its rules. */
const typed = z.string().trim();
const quantity = (value: string) => parseQty(value) ?? Number.NaN;
const wholeNumber = (value: string) => (/^\d+$/.test(value) ? Number(value) : Number.NaN);

export type OfferCategory = Pick<CategoryInput, 'comparisonUnit' | 'sellingUnits'>;
const termsSchema = offerInputSchema.omit({ productId: true, locationId: true });

/** Weight in kilograms, volume in litres, money in birr. Values that follow from the unit are calculated. */
export const offerForm = (category: OfferCategory) =>
  z
    .object({
      unit: z.enum(UNITS),
      price: typed,
      vatRateBp: z.enum(['0', '1500']),
      minQty: typed,
      stepQty: typed,
      weightGramsPerUnit: typed,
      volumeLitresPerUnit: typed,
      comparisonFactor: typed,
      stockMode: z.enum(STOCK_MODES),
      openingStock: typed,
      lowStock: typed,
    })
    .transform((form) => {
      const size = {
        unit: form.unit,
        // Three decimals of a kilogram are grams.
        weightGramsPerUnit: fixedWeightGrams(form.unit) ?? quantity(form.weightGramsPerUnit),
        volumeLitresPerUnit: fixedVolumeLitres(form.unit) ?? wholeNumber(form.volumeLitresPerUnit || '0'),
      };
      const counted = form.stockMode === 'COUNTED';
      return {
        ...size,
        comparisonFactor: fixedFactor(size, category.comparisonUnit) ?? quantity(form.comparisonFactor),
        price: parseBirr(form.price) ?? Number.NaN,
        vatRateBp: form.vatRateBp === '0' ? (0 as const) : (1500 as const),
        minQty: quantity(form.minQty),
        stepQty: quantity(form.stepQty),
        stockMode: form.stockMode,
        ...(counted
          ? { openingStock: quantity(form.openingStock || '0'), lowStock: quantity(form.lowStock || '0') }
          : {}),
      };
    })
    .superRefine((offer, context) => {
      for (const path of packProblems(offer, category)) {
        context.addIssue({ code: 'custom', path: [path], message: 'does not fit the unit' });
      }
    })
    .pipe(termsSchema);
export type OfferTerms = z.output<ReturnType<typeof offerForm>>;
export type OfferValues = z.input<ReturnType<typeof offerForm>>;

export function newOfferValues(unit: Unit, vatRegistered: boolean | undefined) {
  return {
    unit,
    price: '',
    // Staff cannot see whether the business is registered, so they have to choose.
    vatRateBp: vatRegistered === undefined ? ('' as '0') : vatRegistered ? ('1500' as const) : ('0' as const),
    minQty: '1',
    stepQty: '1',
    weightGramsPerUnit: '',
    volumeLitresPerUnit: '',
    comparisonFactor: '',
    stockMode: 'COUNTED' as const,
    openingStock: '',
    lowStock: '',
  } satisfies OfferValues;
}

export function offerValues({ offer, stock }: OfferView): OfferValues {
  return {
    unit: offer.unit,
    price: (offer.price / 100).toFixed(2).replace(/\.00$/, ''),
    vatRateBp: offer.vatRateBp === 0 ? '0' : '1500',
    minQty: formatQty(offer.minQty),
    stepQty: formatQty(offer.stepQty),
    weightGramsPerUnit: formatQty(offer.weightGramsPerUnit),
    volumeLitresPerUnit: String(offer.volumeLitresPerUnit),
    comparisonFactor: formatQty(offer.comparisonFactor),
    stockMode: offer.stockMode,
    openingStock: '',
    lowStock: stock?.lowStock ? formatQty(stock.lowStock) : '',
  };
}

export const adjustForm = (unit: Unit) =>
  z
    .object({
      direction: z.enum(['IN', 'OUT']),
      qty: typed,
      /** Already in the language of the person, because it is kept as written. */
      reason: typed,
    })
    .transform(({ direction, qty, reason }) => ({
      qty: quantity(qty) * (direction === 'IN' ? 1 : -1),
      reason,
    }))
    // The rules of the API, with the field names of this form.
    .pipe(
      z.object({
        qty: stockAdjustSchema.shape.onHandDelta.refine(
          (delta) => fitsUnit(unit, delta),
          'does not fit the unit',
        ),
        reason: stockAdjustSchema.shape.reason,
      }),
    )
    .transform(({ qty, reason }) => ({ onHandDelta: qty, reason }));
export const adjustValues: z.input<ReturnType<typeof adjustForm>> = { direction: 'IN', qty: '', reason: '' };

const words = typed.transform((value) =>
  value
    .split(/[,፣]/)
    .map((word) => word.trim())
    .filter(Boolean),
);
export const proposeForm = z
  .object({ categoryId: typed, name: z.object({ en: typed, am: typed }), brand: typed, searchWords: words })
  .transform(({ categoryId, name, brand, searchWords }) => ({
    categoryId,
    // Our staff add the missing language when they check the item.
    name: { en: name.en || name.am, am: name.am || name.en },
    attributes: {},
    ...(brand ? { brand } : {}),
    ...(searchWords.length > 0 ? { searchWords } : {}),
  }))
  .pipe(productInputSchema);
export const proposeValues: z.input<typeof proposeForm> = {
  categoryId: '',
  name: { en: '', am: '' },
  brand: '',
  searchWords: '',
};
