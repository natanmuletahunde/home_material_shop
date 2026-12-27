import { am } from './am';
import { en } from './en';

export type Language = 'en' | 'am';
export type TranslationKey = keyof typeof en;
export const translations: Record<Language, Record<TranslationKey, string>> = { en, am };

export function translate(
  language: Language,
  key: TranslationKey,
  values: Record<string, string | number> = {},
): string {
  return translations[language][key].replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(values[name] ?? ''),
  );
}
