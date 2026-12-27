import type { Language } from './i18n';

/** Money is always whole santim (1 birr = 100 santim); quantities are whole thousandths of a unit. */

function assertWhole(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a whole number of 0 or more`);
  }
}

/** Divides and rounds half up. BigInt avoids losing precision on large orders. */
function divideRounded(numerator: bigint, denominator: bigint): number {
  const result = Number((2n * numerator + denominator) / (2n * denominator));
  if (!Number.isSafeInteger(result)) throw new RangeError('Amount is too large');
  return result;
}

export function lineTotalSantim(unitPriceSantim: number, qtyMilli: number): number {
  assertWhole(unitPriceSantim, 'unitPriceSantim');
  assertWhole(qtyMilli, 'qtyMilli');
  return divideRounded(BigInt(unitPriceSantim) * BigInt(qtyMilli), 1000n);
}

/** VAT contained in a price that already includes it. */
export function vatInsideSantim(grossSantim: number, vatRateBp: number): number {
  assertWhole(grossSantim, 'grossSantim');
  assertWhole(vatRateBp, 'vatRateBp');
  return divideRounded(BigInt(grossSantim) * BigInt(vatRateBp), 10_000n + BigInt(vatRateBp));
}

/** Price per comparison unit, for example per quintal when the item is sold in 50 kg bags (factor 500). */
export function comparisonPriceSantim(priceSantim: number, comparisonFactorMilli: number): number {
  assertWhole(priceSantim, 'priceSantim');
  assertWhole(comparisonFactorMilli, 'comparisonFactorMilli');
  if (comparisonFactorMilli === 0) throw new RangeError('comparisonFactorMilli must be above 0');
  return divideRounded(BigInt(priceSantim) * 1000n, BigInt(comparisonFactorMilli));
}

export function formatMoney(santim: number, language: Language): string {
  assertWhole(santim, 'santim');
  const birr = String(Math.floor(santim / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const amount = `${birr}.${String(santim % 100).padStart(2, '0')}`;
  return language === 'am' ? `${amount} ብር` : `ETB ${amount}`;
}

/** Reads what a person typed, such as "1,980.5". Returns null when it is not a valid amount. */
export function parseBirr(input: string): number | null {
  const match = /^(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const birr = Number((match[1] ?? '').replaceAll(',', ''));
  return birr * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
