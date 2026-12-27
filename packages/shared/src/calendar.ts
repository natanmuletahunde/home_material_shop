import type { Language } from './i18n';

export type CalendarKind = 'ETHIOPIAN' | 'GREGORIAN';
export interface DateParts {
  year: number;
  month: number;
  day: number;
}

/** Ethiopia is UTC+3 all year. */
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const UNIX_EPOCH_JDN = 2_440_588;
const ETHIOPIC_EPOCH = 1_723_856;

const ETHIOPIAN_MONTHS: Record<Language, readonly string[]> = {
  en: [
    'Meskerem',
    'Tikimt',
    'Hidar',
    'Tahsas',
    'Tir',
    'Yekatit',
    'Megabit',
    'Miazia',
    'Ginbot',
    'Sene',
    'Hamle',
    'Nehase',
    'Pagumen',
  ],
  am: ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን'],
};
const GREGORIAN_MONTHS: Record<Language, readonly string[]> = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  am: ['ጃንዋሪ', 'ፌብሩዋሪ', 'ማርች', 'ኤፕሪል', 'ሜይ', 'ጁን', 'ጁላይ', 'ኦገስት', 'ሴፕቴምበር', 'ኦክቶበር', 'ኖቬምበር', 'ዲሴምበር'],
};

function inAddis(date: Date): Date {
  return new Date(date.getTime() + ADDIS_OFFSET_MS);
}

export function addisDateParts(date: Date): DateParts {
  const local = inAddis(date);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

/** The business day in Addis Ababa, as YYYY-MM-DD. */
export function addisDay(date: Date): string {
  return inAddis(date).toISOString().slice(0, 10);
}

export function gregorianToEthiopian({ year, month, day }: DateParts): DateParts {
  const julianDay = Math.floor(Date.UTC(year, month - 1, day) / DAY_MS) + UNIX_EPOCH_JDN;
  const days = julianDay - ETHIOPIC_EPOCH;
  const inCycle = days % 1461;
  const dayOfYear = (inCycle % 365) + 365 * Math.floor(inCycle / 1460);
  return {
    year: 4 * Math.floor(days / 1461) + Math.floor(inCycle / 365) - Math.floor(inCycle / 1460),
    month: Math.floor(dayOfYear / 30) + 1,
    day: (dayOfYear % 30) + 1,
  };
}

export function ethiopianToGregorian({ year, month, day }: DateParts): DateParts {
  const julianDay =
    ETHIOPIC_EPOCH + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * (month - 1) + day - 1;
  const date = new Date((julianDay - UNIX_EPOCH_JDN) * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function formatDate(date: Date, calendar: CalendarKind, language: Language): string {
  const gregorian = addisDateParts(date);
  const parts = calendar === 'ETHIOPIAN' ? gregorianToEthiopian(gregorian) : gregorian;
  const names = calendar === 'ETHIOPIAN' ? ETHIOPIAN_MONTHS : GREGORIAN_MONTHS;
  const month = names[language][parts.month - 1];
  return language === 'am' ? `${month} ${parts.day}, ${parts.year}` : `${parts.day} ${month} ${parts.year}`;
}

const DAY_PARTS: Record<Language, readonly [string, string, string, string]> = {
  en: ['night', 'morning', 'afternoon', 'evening'],
  am: ['ሌሊት', 'ጠዋት', 'ከሰዓት', 'ምሽት'],
};

/**
 * Always names the part of the day and shows both clocks, because "2:00" means 8:00 AM to many readers.
 * English: "8:00 AM (2:00 morning, Ethiopian time)". Amharic: "ጠዋት 2:00 (8:00 AM)".
 */
export function formatTime(date: Date, language: Language): string {
  const { international, ethiopian, part } = clockParts(date, language);
  return language === 'am'
    ? `${part} ${ethiopian} (${international})`
    : `${international} (${ethiopian} ${part}, Ethiopian time)`;
}

function clockParts(date: Date, language: Language) {
  const local = inAddis(date);
  const hour = local.getUTCHours();
  const minute = String(local.getUTCMinutes()).padStart(2, '0');
  const international = `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
  const ethiopian = `${(hour + 6) % 12 || 12}:${minute}`;
  return { international, ethiopian, part: DAY_PARTS[language][Math.floor(hour / 6)] ?? '' };
}

/**
 * From one time to another on the same day, with each clock written once.
 * English: "6:00 AM – 12:00 PM (12:00 – 6:00 Ethiopian time)". Amharic: "ጠዋት 12:00 – ከሰዓት 6:00 (6:00 AM – 12:00 PM)".
 */
export function formatSpan(from: Date, to: Date, language: Language): string {
  const [start, end] = [clockParts(from, language), clockParts(to, language)];
  return language === 'am'
    ? `${start.part} ${start.ethiopian} – ${end.part} ${end.ethiopian} (${start.international} – ${end.international})`
    : `${start.international} – ${end.international} (${start.ethiopian} – ${end.ethiopian} Ethiopian time)`;
}

/** The same for minutes after midnight. */
export const formatHours = (from: number, to: number, language: Language): string =>
  formatSpan(new Date(from * 60_000 - ADDIS_OFFSET_MS), new Date(to * 60_000 - ADDIS_OFFSET_MS), language);

/** Clock text for minutes after midnight, as used in opening hours. */
export function formatMinutes(minutes: number, language: Language): string {
  return formatTime(new Date(minutes * 60_000 - ADDIS_OFFSET_MS), language);
}

const pad = (value: number, length: number) => String(value).padStart(length, '0');

/** Turns a typed date of either calendar into YYYY-MM-DD, or null when that day does not exist. */
export function dayFromParts(parts: DateParts, calendar: CalendarKind): string | null {
  const { year, month, day } = parts;
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 2200) return null;
  if (month < 1 || month > 13 || day < 1 || day > 31) return null;
  const { year: y, month: m, day: d } = calendar === 'ETHIOPIAN' ? ethiopianToGregorian(parts) : parts;
  const result = `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
  const back = partsFromDay(result, calendar);
  return back.year === year && back.month === month && back.day === day ? result : null;
}

export function partsFromDay(day: string, calendar: CalendarKind): DateParts {
  const date = new Date(`${day}T00:00:00Z`);
  const parts = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  return calendar === 'ETHIOPIAN' ? gregorianToEthiopian(parts) : parts;
}

/** Text for a calendar day such as a licence expiry, which has no time of day. */
export function formatDay(day: string, calendar: CalendarKind, language: Language): string {
  return formatDate(new Date(`${day}T12:00:00Z`), calendar, language);
}
