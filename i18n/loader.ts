import type { Language } from './types';
import { BASE_CUSTOMER_EN } from './base.en';
import { CUSTOMER_AREA_EN } from './customerArea.en';

export type DictionaryArea = 'customer' | 'portal' | 'admin' | 'signup';

const loadedDicts: Record<Language, Record<string, string>> = {
  en: { ...BASE_CUSTOMER_EN, ...CUSTOMER_AREA_EN },
  sw: {},
};

const loadedAreaKeys = new Set<string>(['customer:en']);
const inFlight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

let activeLang: Language = 'en';

export function subscribeDictionaries(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function setLoaderActiveLanguage(lang: Language): void {
  activeLang = lang === 'sw' ? 'sw' : 'en';
}

export function getLoaderActiveLanguage(): Language {
  return activeLang;
}

export function getLoadedDictionary(lang: Language): Record<string, string> {
  return loadedDicts[lang];
}

export function isAreaLoaded(area: DictionaryArea, lang: Language): boolean {
  return loadedAreaKeys.has(`${area}:${lang}`);
}

export async function loadAreaDictionary(area: DictionaryArea, lang: Language): Promise<void> {
  const key = `${area}:${lang}`;
  if (loadedAreaKeys.has(key)) return;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    if (area === 'customer') {
      if (lang === 'sw') {
        const [{ BASE_CUSTOMER_SW }, { CUSTOMER_AREA_SW }] = await Promise.all([
          import('./base.sw'),
          import('./customerArea.sw'),
        ]);
        Object.assign(loadedDicts.sw, BASE_CUSTOMER_SW, CUSTOMER_AREA_SW);
      }
    } else if (area === 'portal') {
      if (lang === 'en') {
        const { PORTAL_AREA_EN } = await import('./portalArea.en');
        Object.assign(loadedDicts.en, PORTAL_AREA_EN);
      } else {
        const { PORTAL_AREA_SW } = await import('./portalArea.sw');
        Object.assign(loadedDicts.sw, PORTAL_AREA_SW);
      }
    } else if (area === 'admin') {
      if (lang === 'en') {
        const { ADMIN_AREA_EN } = await import('./adminArea.en');
        Object.assign(loadedDicts.en, ADMIN_AREA_EN);
      } else {
        const { ADMIN_AREA_SW } = await import('./adminArea.sw');
        Object.assign(loadedDicts.sw, ADMIN_AREA_SW);
      }
    } else if (area === 'signup') {
      if (lang === 'en') {
        const { SIGNUP_AREA_EN } = await import('./signupArea.en');
        Object.assign(loadedDicts.en, SIGNUP_AREA_EN);
      } else {
        const { SIGNUP_AREA_SW } = await import('./signupArea.sw');
        Object.assign(loadedDicts.sw, SIGNUP_AREA_SW);
      }
    }
    loadedAreaKeys.add(key);
    notifyListeners();
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}

export async function ensureLanguageLoaded(lang: Language, areas: DictionaryArea[]): Promise<void> {
  await Promise.all(areas.map((a) => loadAreaDictionary(a, lang)));
}

export function lookupLoadedTranslation(
  key: string,
  lang: Language = activeLang,
  params?: Record<string, string | number | null | undefined>
): string {
  const dict = loadedDicts[lang] || loadedDicts.en;
  let text = dict[key] ?? loadedDicts.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      const val = v == null ? '' : String(v);
      text = text.split(`{{${k}}}`).join(val);
      text = text.split(`{${k}}`).join(val);
    }
  }
  return text;
}
