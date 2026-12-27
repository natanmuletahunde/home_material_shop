/** Amharic letter families that sound the same: [first letter of the variant, first letter it becomes]. */
const SAME_SOUND: ReadonlyArray<readonly [number, number]> = [
  [0x1210, 0x1200], // ሐ → ሀ
  [0x1280, 0x1200], // ኀ → ሀ
  [0x1220, 0x1230], // ሠ → ሰ
  [0x12d0, 0x12a0], // ዐ → አ
  [0x1340, 0x1338], // ፀ → ጸ
];
/** ሃ and ኣ are also written for ሀ and አ. */
const SAME_VOWEL = new Map([
  [0x1203, 0x1200],
  [0x12a3, 0x12a0],
]);

function normaliseLetter(letter: string): string {
  let code = letter.codePointAt(0) ?? 0;
  for (const [from, to] of SAME_SOUND) {
    if (code >= from && code <= from + 6) code = to + (code - from);
  }
  return String.fromCodePoint(SAME_VOWEL.get(code) ?? code);
}

/** The words of a text in one spelling, in their order. "12mm" and "12 mm" give the same words. */
export function normaliseWords(text: string): string[] {
  const clean = Array.from(text.normalize('NFC').toLowerCase(), normaliseLetter)
    .join('')
    // Sizes are written "20x20x40", "20 x 20 x 40" or "20×20×40".
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1 x ')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ');
  return clean.split(/\s+/).filter(Boolean);
}

/** The same words must come out for every accepted spelling, both when saving and when searching. */
export function searchTokens(text: string): string[] {
  return [...new Set(normaliseWords(text))];
}
