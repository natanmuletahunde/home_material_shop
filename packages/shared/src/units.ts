export const UNITS = [
  'QUINTAL',
  'BAG_50KG',
  'KG',
  'BAR',
  'M3',
  'TRUCKLOAD',
  'PIECE',
  'SHEET',
  'METRE',
  'M2',
  'LITRE',
  'ROLL',
] as const;
export type Unit = (typeof UNITS)[number];

/** 2500 becomes "2.5". */
export function formatQty(qtyMilli: number): string {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli < 0) throw new RangeError('qtyMilli must be 0 or more');
  const whole = Math.floor(qtyMilli / 1000);
  const rest = String(qtyMilli % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return rest ? `${whole}.${rest}` : String(whole);
}

/** Reads a typed quantity such as "1,250.5" as thousandths. Null when it is not a valid quantity. */
export function parseQty(input: string): number | null {
  const match = /^(\d{1,6}|\d{1,3},\d{3})(?:\.(\d{1,3}))?$/.exec(input.trim());
  if (!match) return null;
  return Number((match[1] ?? '').replace(',', '')) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
}

const GRAMS: Partial<Record<Unit, number>> = { KG: 1000, BAG_50KG: 50_000, QUINTAL: 100_000 };
/** Nobody can buy half a bar or half a truckload. */
const WHOLE_ONLY: readonly Unit[] = ['BAG_50KG', 'BAR', 'TRUCKLOAD', 'PIECE', 'SHEET', 'ROLL'];
export const fitsUnit = (unit: Unit, qtyMilli: number): boolean =>
  !WHOLE_ONLY.includes(unit) || qtyMilli % 1000 === 0;

export interface Pack {
  unit: Unit;
  /** How many comparison units one selling unit holds, in thousandths. */
  comparisonFactor: number;
  weightGramsPerUnit: number;
  volumeLitresPerUnit: number;
  minQty: number;
  stepQty: number;
  openingStock?: number | undefined;
  lowStock?: number | undefined;
}
const AMOUNTS = ['minQty', 'stepQty', 'openingStock', 'lowStock'] as const;

export const fixedWeightGrams = (unit: Unit): number | undefined => GRAMS[unit];
/** One cubic metre is 1,000 litres. */
export const fixedVolumeLitres = (unit: Unit): number | undefined => (unit === 'M3' ? 1000 : undefined);

/** The factor when it follows from weight or volume. Undefined when the supplier has to state it. */
export function fixedFactor(
  pack: Pick<Pack, 'unit' | 'weightGramsPerUnit' | 'volumeLitresPerUnit'>,
  comparisonUnit: Unit,
): number | undefined {
  if (pack.unit === comparisonUnit) return 1000;
  const grams = GRAMS[comparisonUnit];
  if (grams) return Math.round((pack.weightGramsPerUnit * 1000) / grams);
  // Thousandths of a cubic metre are litres.
  return comparisonUnit === 'M3' ? pack.volumeLitresPerUnit : undefined;
}

/**
 * Names the fields that contradict the unit. A wrong factor would make an offer look cheaper than it
 * is, so the server checks this too.
 */
export function packProblems(
  pack: Pack,
  category: { comparisonUnit: Unit; sellingUnits: readonly Unit[] },
): Array<keyof Pack> {
  const problems: Array<keyof Pack> = [];
  const weight = fixedWeightGrams(pack.unit);
  const volume = fixedVolumeLitres(pack.unit);
  const factor = fixedFactor(pack, category.comparisonUnit);
  if (!category.sellingUnits.includes(pack.unit)) problems.push('unit');
  if (weight !== undefined && weight !== pack.weightGramsPerUnit) problems.push('weightGramsPerUnit');
  if (volume !== undefined && volume !== pack.volumeLitresPerUnit) problems.push('volumeLitresPerUnit');
  // "One truck of sand" says nothing without its volume.
  const needsVolume = pack.unit === 'TRUCKLOAD' || category.comparisonUnit === 'M3';
  if (needsVolume && pack.volumeLitresPerUnit === 0) problems.push('volumeLitresPerUnit');
  else if (factor !== undefined && factor !== pack.comparisonFactor) problems.push('comparisonFactor');
  return [...problems, ...AMOUNTS.filter((field) => !fitsUnit(pack.unit, pack[field] ?? 0))];
}

/** A quantity must reach the minimum and then grow in whole steps. */
export function isQtyAllowed(qtyMilli: number, minQtyMilli: number, stepQtyMilli: number): boolean {
  return qtyMilli >= minQtyMilli && (qtyMilli - minQtyMilli) % stepQtyMilli === 0;
}

/** Theoretical rebar weight: diameter² / 162 kg per metre. Real bars can be lighter. */
export function rebarWeightGrams(diameterMm: number, lengthMm: number): number {
  return Math.round((diameterMm * diameterMm * lengthMm) / 162);
}
