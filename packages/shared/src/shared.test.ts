import { describe, expect, it } from 'vitest';
import {
  addisDay,
  categoryInputSchema,
  comparisonPriceSantim,
  dayFromParts,
  ethiopianToGregorian,
  fixedFactor,
  formatDate,
  formatDay,
  formatHours,
  formatMinutes,
  formatMoney,
  formatQty,
  formatTime,
  gregorianToEthiopian,
  isOpenAt,
  isQtyAllowed,
  licenceIsValid,
  lineTotalSantim,
  maskMobile,
  normaliseMobile,
  normaliseWords,
  offerPatchSchema,
  offerState,
  type Pack,
  packProblems,
  parseBirr,
  parseQty,
  partsFromDay,
  productDecisionSchema,
  rebarWeightGrams,
  searchTokens,
  translate,
  translations,
  vatInsideSantim,
} from './index';

describe('money', () => {
  it('matches the worked example in the design', () => {
    expect(lineTotalSantim(198_000, 25_000)).toBe(4_950_000);
    expect(vatInsideSantim(4_950_000, 1500)).toBe(645_652);
  });
  it('rounds half up', () => {
    expect(lineTotalSantim(1, 499)).toBe(0);
    expect(lineTotalSantim(1, 500)).toBe(1);
    expect(lineTotalSantim(333, 1500)).toBe(500);
  });
  it('stays exact where normal multiplication would not', () => {
    expect(Math.round((9_999_999_997 * 3_000_167) / 1000)).toBe(30_001_669_991_000); // one santim too much
    expect(lineTotalSantim(9_999_999_997, 3_000_167)).toBe(30_001_669_990_999);
    expect(() => lineTotalSantim(10_000_000_000, 1_000_000_000_000)).toThrow(RangeError);
  });
  it('rejects decimals and negatives', () => {
    expect(() => lineTotalSantim(1.5, 1000)).toThrow(RangeError);
    expect(() => lineTotalSantim(-1, 1000)).toThrow(RangeError);
  });
  it('has no VAT at rate 0', () => expect(vatInsideSantim(1000, 0)).toBe(0));
  it('compares a 50 kg bag per quintal', () => expect(comparisonPriceSantim(99_000, 500)).toBe(198_000));
  it('formats both languages', () => {
    expect(formatMoney(198_000, 'en')).toBe('ETB 1,980.00');
    expect(formatMoney(198_000, 'am')).toBe('1,980.00 ብር');
    expect(formatMoney(123_456_789_05, 'en')).toBe('ETB 123,456,789.05');
    expect(formatMoney(5, 'en')).toBe('ETB 0.05');
  });
  it.each([
    ['1980', 198_000],
    ['1,980.5', 198_050],
    [' 0.05 ', 5],
    ['1,98', null],
    ['12.345', null],
    ['-5', null],
    ['', null],
  ])('reads %j', (input, expected) => expect(parseBirr(input)).toBe(expected));
});

describe('units', () => {
  it('formats quantities', () => {
    expect([2500, 25_000, 1, 0].map(formatQty)).toEqual(['2.5', '25', '0.001', '0']);
  });
  it('checks minimum and step', () => {
    expect(isQtyAllowed(5000, 5000, 1000)).toBe(true);
    expect(isQtyAllowed(5500, 5000, 1000)).toBe(false);
    expect(isQtyAllowed(4000, 5000, 1000)).toBe(false);
  });
  it('estimates rebar weight', () => expect(rebarWeightGrams(12, 12_000)).toBe(10_667));
});

describe('selling units', () => {
  const pack = (change: Partial<Pack>): Pack => ({
    unit: 'QUINTAL',
    comparisonFactor: 1000,
    weightGramsPerUnit: 100_000,
    volumeLitresPerUnit: 70,
    minQty: 1000,
    stepQty: 1000,
    ...change,
  });
  it.each<[string, Partial<Pack>, Pack['unit'], number]>([
    ['a 50 kg bag is half a quintal', { unit: 'BAG_50KG', weightGramsPerUnit: 50_000 }, 'QUINTAL', 500],
    ['a kilogram is a hundredth of a quintal', { unit: 'KG', weightGramsPerUnit: 1000 }, 'QUINTAL', 10],
    ['a quintal is 100 kg', {}, 'KG', 100_000],
    ['a 12 mm bar of 12 m weighs 10.667 kg', { unit: 'BAR', weightGramsPerUnit: 10_667 }, 'KG', 10_667],
    [
      'a truck of 10,000 litres holds 10 m³',
      { unit: 'TRUCKLOAD', volumeLitresPerUnit: 10_000 },
      'M3',
      10_000,
    ],
  ])('knows that %s', (_name, change, comparisonUnit, comparisonFactor) => {
    const full = pack({ ...change, comparisonFactor });
    expect(fixedFactor(full, comparisonUnit)).toBe(comparisonFactor);
    expect(packProblems(full, { comparisonUnit, sellingUnits: [full.unit] })).toEqual([]);
    const wrong = { ...full, comparisonFactor: comparisonFactor + 1 };
    expect(packProblems(wrong, { comparisonUnit, sellingUnits: [full.unit] })).toEqual(['comparisonFactor']);
  });
  it('lets the shop state what cannot be calculated', () => {
    const sheet = pack({ unit: 'SHEET', comparisonFactor: 1660 });
    expect(fixedFactor(sheet, 'M2')).toBeUndefined();
    expect(packProblems(sheet, { comparisonUnit: 'M2', sellingUnits: ['SHEET'] })).toEqual([]);
  });
  it('refuses parts of things that are sold whole', () => {
    const rule = { comparisonUnit: 'PIECE', sellingUnits: ['PIECE', 'M3'] } as const;
    expect(packProblems(pack({ unit: 'PIECE', minQty: 1500, stepQty: 500 }), rule)).toEqual([
      'minQty',
      'stepQty',
    ]);
    const stock = pack({ unit: 'PIECE', openingStock: 2500, lowStock: 100 });
    expect(packProblems(stock, rule)).toEqual(['openingStock', 'lowStock']);
    const sand = pack({
      unit: 'M3',
      openingStock: 2500,
      volumeLitresPerUnit: 1000,
      minQty: 500,
      stepQty: 500,
    });
    expect(packProblems(sand, rule)).toEqual([]);
  });
  it.each([
    ['2.5', 2500],
    ['1,250.125', 1_250_125],
    [' 40 ', 40_000],
    ['0.0001', null],
    ['1,2', null],
    ['-3', null],
    ['', null],
  ])('reads the typed quantity %j as %j', (typed, milli) => expect(parseQty(typed)).toBe(milli));
});

describe('catalogue rules', () => {
  it('names the state of a price', () => {
    const now = new Date('2027-01-01T06:00:00Z');
    const state = (validUntil: string, active = true) => offerState({ active, validUntil }, now);
    expect(state('2027-01-01T06:00:00Z')).toBe('EXPIRED');
    expect(state('2027-01-01T06:00:01Z')).toBe('EXPIRING');
    expect(state('2027-01-01T12:00:00Z')).toBe('EXPIRING');
    expect(state('2027-01-01T12:00:01Z')).toBe('VALID');
    expect(state('2027-01-09T00:00:00Z', false)).toBe('INACTIVE');
  });
  it('asks for what each decision needs', () => {
    const ok = (value: object) => productDecisionSchema.safeParse(value).success;
    const mergeIntoId = 'a'.repeat(24);
    expect([ok({ decision: 'APPROVE' }), ok({ decision: 'REJECT', reason: 'x' })]).toEqual([true, true]);
    expect(ok({ decision: 'MERGE', mergeIntoId })).toBe(true);
    expect([ok({ decision: 'REJECT' }), ok({ decision: 'MERGE' })]).toEqual([false, false]);
    expect(ok({ decision: 'APPROVE', mergeIntoId })).toBe(false);
  });
  it('does not let a change move an offer to another item, branch or unit', () => {
    for (const field of ['productId', 'locationId', 'unit', 'openingStock']) {
      expect(offerPatchSchema.safeParse({ [field]: 'x' }).success, field).toBe(false);
    }
    expect(offerPatchSchema.safeParse({ price: 1 }).success).toBe(true);
    expect(offerPatchSchema.safeParse({ price: 0 }).success).toBe(false);
  });
  it('compares prices only by units of a fixed size', () => {
    expect(categoryInputSchema.shape.comparisonUnit.safeParse('TRUCKLOAD').success).toBe(false);
    expect(categoryInputSchema.shape.comparisonUnit.safeParse('M3').success).toBe(true);
  });
});

describe('phone', () => {
  it.each([
    ['0911 234 567', '+251911234567'],
    ['911234567', '+251911234567'],
    ['+251 711-234-567', '+251711234567'],
    ['251911234567', '+251911234567'],
    ['0111234567', null],
    ['09112345678', null],
    ['+254711234567', null],
  ])('normalises %s', (input, expected) => expect(normaliseMobile(input)).toBe(expected));
  it('masks', () => expect(maskMobile('+251911234567')).toBe('+251 9•• ••• 567'));
});

describe('calendar', () => {
  it('agrees with the built-in calendar on every day from 1990 to 2060', () => {
    const format = new Intl.DateTimeFormat('en-u-ca-ethiopic', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    const wrong: string[] = [];
    for (let time = Date.UTC(1990, 0, 1); time < Date.UTC(2060, 0, 1); time += 86_400_000) {
      const date = new Date(time);
      const gregorian = {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
      };
      const ours = gregorianToEthiopian(gregorian);
      const parts = Object.fromEntries(
        format.formatToParts(date).map((p) => [p.type, Number.parseInt(p.value, 10)]),
      );
      const same = ours.year === parts.year && ours.month === parts.month && ours.day === parts.day;
      const back = ethiopianToGregorian(ours);
      const roundTrip =
        back.year === gregorian.year && back.month === gregorian.month && back.day === gregorian.day;
      if (!same || !roundTrip) wrong.push(date.toISOString());
    }
    expect(wrong).toEqual([]);
  });
  it('uses the Addis Ababa day, not the UTC day', () => {
    const lateEvening = new Date('2026-12-26T21:30:00Z');
    expect(addisDay(lateEvening)).toBe('2026-12-27');
    expect(formatDate(lateEvening, 'ETHIOPIAN', 'en')).toBe('18 Tahsas 2019');
    expect(formatDate(lateEvening, 'GREGORIAN', 'en')).toBe('27 December 2026');
  });
  it.each([
    ['2026-12-26T05:00:00Z', 'ጠዋት 2:00 (8:00 AM)', '8:00 AM (2:00 morning, Ethiopian time)'],
    ['2026-12-26T11:00:00Z', 'ከሰዓት 8:00 (2:00 PM)', '2:00 PM (8:00 afternoon, Ethiopian time)'],
    ['2026-12-26T16:00:00Z', 'ምሽት 1:00 (7:00 PM)', '7:00 PM (1:00 evening, Ethiopian time)'],
    ['2026-12-26T21:05:00Z', 'ሌሊት 6:05 (12:05 AM)', '12:05 AM (6:05 night, Ethiopian time)'],
  ])('shows both clocks for %s', (iso, amharic, english) => {
    expect(formatTime(new Date(iso), 'am')).toBe(amharic);
    expect(formatTime(new Date(iso), 'en')).toBe(english);
  });
});

describe('search', () => {
  it('treats same-sounding letters as equal', () => {
    expect(searchTokens('ሐመር')).toEqual(searchTokens('ሀመር'));
    expect(searchTokens('ፀሐይ')).toEqual(searchTokens('ጸሀይ'));
    expect(searchTokens('ዓለም')).toEqual(searchTokens('አለም'));
    expect(searchTokens('ሠራተኛ')).toEqual(searchTokens('ሰራተኛ'));
  });
  it('keeps different words different', () => expect(searchTokens('ብረት')).not.toEqual(searchTokens('ብርት')));
  it('separates a number from its unit, and keeps repeated words in names', () => {
    expect(searchTokens('Rebar 12mm')).toEqual(searchTokens('rebar 12 mm'));
    for (const size of ['20x20x40', '20 X 20 X 40', '20×20×40']) {
      expect(normaliseWords(`Block ${size}`)).toEqual(['block', '20', 'x', '20', 'x', '40']);
    }
  });
  it('splits, lowercases and keeps decimals', () => {
    expect(searchTokens('Cement OPC 42.5, cement.')).toEqual(['cement', 'opc', '42.5']);
  });
});

describe('translations', () => {
  const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();
  it('has the same keys and placeholders in both languages, with no empty text', () => {
    for (const [key, english] of Object.entries(translations.en)) {
      const amharic = translations.am[key as keyof typeof translations.am];
      expect(amharic, key).toBeTruthy();
      expect(placeholders(amharic), key).toEqual(placeholders(english));
    }
  });
  it('fills in values', () =>
    expect(translate('en', 'login.resendIn', { seconds: 9 })).toBe('Send a new code in 9 s'));
});

describe('typed dates', () => {
  it.each([
    ['ETHIOPIAN', { year: 2019, month: 4, day: 18 }, '2026-12-27'],
    ['ETHIOPIAN', { year: 2015, month: 13, day: 6 }, '2023-09-11'],
    ['ETHIOPIAN', { year: 2016, month: 13, day: 6 }, null],
    ['ETHIOPIAN', { year: 2019, month: 4, day: 31 }, null],
    ['GREGORIAN', { year: 2028, month: 2, day: 29 }, '2028-02-29'],
    ['GREGORIAN', { year: 2027, month: 2, day: 29 }, null],
    ['GREGORIAN', { year: 2027, month: 13, day: 1 }, null],
    ['GREGORIAN', { year: 27, month: 1, day: 1 }, null],
    ['GREGORIAN', { year: Number.NaN, month: 1, day: 1 }, null],
  ] as const)('%s %o is %s', (calendar, parts, day) => {
    expect(dayFromParts(parts, calendar)).toBe(day);
    if (day) expect(partsFromDay(day, calendar)).toEqual(parts);
  });
  it('shows opening hours in both clocks', () => {
    expect(formatMinutes(480, 'en')).toBe('8:00 AM (2:00 morning, Ethiopian time)');
    expect(formatHours(360, 720, 'en')).toBe('6:00 AM – 12:00 PM (12:00 – 6:00 Ethiopian time)');
    expect(formatHours(360, 720, 'am')).toBe('ጠዋት 12:00 – ከሰዓት 6:00 (6:00 AM – 12:00 PM)');
    expect(formatDay('2026-12-27', 'ETHIOPIAN', 'en')).toBe('18 Tahsas 2019');
  });
});

describe('supplier rules', () => {
  const hours = [{ weekday: 0, from: 480, to: 720 }];
  it.each([
    ['2026-12-27T04:59:59Z', false],
    ['2026-12-27T05:00:00Z', true],
    ['2026-12-27T08:59:59Z', true],
    ['2026-12-27T09:00:00Z', false],
    ['2026-12-28T06:00:00Z', false],
  ])('knows whether a shop open on Sunday morning is open at %s', (at, open) => {
    expect(isOpenAt(hours, new Date(at))).toBe(open);
  });
  it('counts the last licence day in Addis Ababa time', () => {
    expect(licenceIsValid('2026-12-27', new Date('2026-12-27T20:59:59Z'))).toBe(true);
    expect(licenceIsValid('2026-12-27', new Date('2026-12-27T21:00:00Z'))).toBe(false);
  });
});
