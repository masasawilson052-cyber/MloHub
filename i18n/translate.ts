import {
  getLoaderActiveLanguage,
  lookupLoadedTranslation,
  setLoaderActiveLanguage,
} from './loader';

export function setActiveLanguage(lang: 'en' | 'sw'): void {
  setLoaderActiveLanguage(lang === 'sw' ? 'sw' : 'en');
}

export function getActiveLanguage(): 'en' | 'sw' {
  return getLoaderActiveLanguage();
}

export function translate(
  key: string,
  lang: 'en' | 'sw' | string = getLoaderActiveLanguage(),
  params?: Record<string, string | number | null | undefined>
): string {
  const normLang: 'en' | 'sw' = lang === 'sw' ? 'sw' : 'en';
  return lookupLoadedTranslation(key, normLang, params);
}

/**
 * Picks a localized data field (e.g. dish.nameEn / dish.nameSw) without inline language ternaries.
 */
export function pickLocalized<T>(lang: 'en' | 'sw' | string, enVal: T, swVal: T): T {
  return lang === 'sw' ? (swVal ?? enVal) : (enVal ?? swVal);
}
