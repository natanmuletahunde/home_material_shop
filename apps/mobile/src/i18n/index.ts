import { type Language, type TranslationKey, translations } from '@hm/shared';
import { getLocales } from 'expo-localization';
import i18next from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';

/** Used only until the person chooses a language. */
export function deviceLanguage(): Language {
  return getLocales()[0]?.languageCode === 'am' ? 'am' : 'en';
}

export async function startI18n(language: Language | null): Promise<void> {
  await i18next.use(initReactI18next).init({
    lng: language ?? deviceLanguage(),
    fallbackLng: 'en',
    resources: { en: { translation: translations.en }, am: { translation: translations.am } },
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
}

export async function changeLanguage(language: Language): Promise<void> {
  if (i18next.isInitialized) await i18next.changeLanguage(language);
}

export function currentLanguage(): Language {
  return i18next.language === 'am' ? 'am' : 'en';
}

export type Text = (key: TranslationKey, values?: Record<string, string | number>) => string;

/** Gives a text function that accepts only keys that exist. */
export function useText(): Text {
  const { t } = useTranslation();
  return (key, values) => String(t(key as never, values as never));
}
