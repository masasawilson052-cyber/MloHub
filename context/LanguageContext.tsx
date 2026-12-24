import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { DishTrustBadgeCode } from '../types/trust';
import { setActiveLanguage } from '../i18n/translate';
import {
  DictionaryArea,
  ensureLanguageLoaded,
  lookupLoadedTranslation,
  subscribeDictionaries,
} from '../i18n/loader';
import type { Language, SignupTranslations, Translations } from '../i18n/types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getDeviceLocaleLanguage } from '../lib/deviceLanguage';

export type { Language, SignupTranslations, Translations };

const LANGUAGE_STORAGE_KEY = 'mlohub_language';
const LANGUAGE_CHOSEN_STORAGE_KEY = 'mlohub_language_chosen';

const TRUST_BADGE_LABELS: Record<Language, Record<DishTrustBadgeCode, string>> = {
  en: {
    VERIFIED_TODAY: 'Verified Today',
    CONFIRMED_RECENTLY: 'Confirmed Recently',
    AGING: 'Audited 3+ Days Ago',
    NEEDS_VERIFICATION: 'Needs Verification',
    UNVERIFIED: 'Unverified Price',
    UNDER_REVIEW: 'Price Under Review',
    DISPUTED: 'Disputed Price',
  },
  sw: {
    VERIFIED_TODAY: 'Imethibitishwa Leo',
    CONFIRMED_RECENTLY: 'Imethibitishwa Hivi Karibuni',
    AGING: 'Ilikaguliwa Siku 3+ Zilizopita',
    NEEDS_VERIFICATION: 'Inahitaji Uhakiki',
    UNVERIFIED: 'Bei Haijathibitishwa',
    UNDER_REVIEW: 'Bei Inakaguliwa',
    DISPUTED: 'Bei Inayobishaniwa',
  },
};

const TRUST_BADGE_EXPLANATIONS: Record<Language, Record<DishTrustBadgeCode, string>> = {
  en: {
    VERIFIED_TODAY: 'Price confirmed accurate within the last 24 hours',
    CONFIRMED_RECENTLY: 'Verified accurate within the last 3 days',
    AGING: 'Last verified between 3 and 7 days ago',
    NEEDS_VERIFICATION: 'Price has not been confirmed in over a week',
    UNVERIFIED: 'Listing imported without manual price audit',
    UNDER_REVIEW: 'A customer recently reported a price difference',
    DISPUTED: 'Customers reported a price mismatch under review',
  },
  sw: {
    VERIFIED_TODAY: 'Bei imethibitishwa kuwa sahihi ndani ya saa 24 zilizopita',
    CONFIRMED_RECENTLY: 'Imethibitishwa kuwa sahihi ndani ya siku 3 zilizopita',
    AGING: 'Ilikaguliwa mara ya mwisho kati ya siku 3 na 7 zilizopita',
    NEEDS_VERIFICATION: 'Bei haijathibitishwa kwa zaidi ya wiki moja',
    UNVERIFIED: 'Orodha iliwekwa bila ukaguzi wa bei',
    UNDER_REVIEW: 'Mteja aliripoti tofauti ya bei hivi karibuni',
    DISPUTED: 'Wateja waliripoti tofauti ya bei inayochunguzwa',
  },
};

export function getTrustBadgeLabel(
  code?: DishTrustBadgeCode | string | null,
  language: Language = 'en'
): string {
  if (!code) return '';
  const key = code as DishTrustBadgeCode;
  return TRUST_BADGE_LABELS[language]?.[key] || TRUST_BADGE_LABELS.en[key] || String(code);
}

export function getTrustBadgeExplanation(
  code?: DishTrustBadgeCode | string | null,
  language: Language = 'en'
): string {
  if (!code) return '';
  const key = code as DishTrustBadgeCode;
  return TRUST_BADGE_EXPLANATIONS[language]?.[key] || TRUST_BADGE_EXPLANATIONS.en[key] || '';
}

export interface LanguageContextType {
  language: Language;
  needsLanguageChoice: boolean;
  setLanguage: (_lang: Language) => void;
  confirmFirstOpenLanguage: (_lang: Language) => void;
  resetLanguageChoice: () => void;
  toggleLanguage: () => void;
  loadArea: (_area: DictionaryArea) => Promise<void>;
  t: (_key: keyof Translations | (string & {}), _params?: Record<string, string | number | null | undefined>) => string;
  getTrustBadgeLabel: (_code?: DishTrustBadgeCode | string | null) => string;
  getTrustBadgeExplanation: (_code?: DishTrustBadgeCode | string | null) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

function readStoredLanguageSync(): Language | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'sw') return saved;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

function persistLanguageLocal(lang: Language): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
      void import('@react-native-async-storage/async-storage')
        .then((mod) => mod.default.setItem(LANGUAGE_STORAGE_KEY, lang))
        .catch(() => {});
    }
  } catch {
    // ignore
  }
}

async function persistLanguageToProfile(lang: Language): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data?.session?.user?.id;
    if (!userId) return;
    await supabase.from('profiles').update({ language: lang }).eq('id', userId);
  } catch {
    // non-fatal: local preference already applied
  }
}

function persistLanguageChosenFlag(chosen: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (chosen) {
        window.localStorage.setItem(LANGUAGE_CHOSEN_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(LANGUAGE_CHOSEN_STORAGE_KEY);
      }
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
      void import('@react-native-async-storage/async-storage')
        .then((mod) =>
          chosen
            ? mod.default.setItem(LANGUAGE_CHOSEN_STORAGE_KEY, '1')
            : mod.default.removeItem(LANGUAGE_CHOSEN_STORAGE_KEY)
        )
        .catch(() => {});
    }
  } catch {
    // ignore
  }
}

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => readStoredLanguageSync() ?? 'en');
  const [needsLanguageChoice, setNeedsLanguageChoice] = useState(false);
  const [dictRev, setDictRev] = useState(0);
  const requestedAreasRef = useRef<Set<DictionaryArea>>(new Set(['customer']));

  useEffect(() => {
    return subscribeDictionaries(() => {
      setDictRev((r) => r + 1);
    });
  }, []);

  useEffect(() => {
    setActiveLanguage(language);
    void ensureLanguageLoaded(language, Array.from(requestedAreasRef.current));
  }, [language]);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
        try {
          const mod = await import('@react-native-async-storage/async-storage');
          const [saved, chosen] = await Promise.all([
            mod.default.getItem(LANGUAGE_STORAGE_KEY),
            mod.default.getItem(LANGUAGE_CHOSEN_STORAGE_KEY),
          ]);
          if (active && (saved === 'en' || saved === 'sw')) {
            setLanguageState(saved);
          } else if (active && chosen !== '1') {
            setLanguageState(getDeviceLocaleLanguage());
            setNeedsLanguageChoice(true);
          }
        } catch {
          // ignore
        }
      }
      if (isSupabaseConfigured() && supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          const userId = data?.session?.user?.id;
          if (userId) {
            const { data: profile } = await supabase
              .from('profiles')
              .select('language')
              .eq('id', userId)
              .maybeSingle();
            const profLang = (profile as { language?: string } | null)?.language;
            if (active && (profLang === 'en' || profLang === 'sw')) {
              setLanguageState(profLang);
              persistLanguageLocal(profLang);
            }
          }
        } catch {
          // ignore
        }
      }
    };
    void hydrate();

    if (!isSupabaseConfigured() || !supabase) {
      return () => {
        active = false;
      };
    }

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user?.id;
      if (!userId) return;
      void (async () => {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('language')
            .eq('id', userId)
            .maybeSingle();
          const profLang = (profile as { language?: string } | null)?.language;
          if (active && (profLang === 'en' || profLang === 'sw')) {
            setLanguageState(profLang);
            persistLanguageLocal(profLang);
          }
        } catch {
          // ignore
        }
      })();
    });

    return () => {
      active = false;
      authSub?.subscription?.unsubscribe();
    };
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setActiveLanguage(lang);
    setLanguageState(lang);
    persistLanguageLocal(lang);
    persistLanguageChosenFlag(true);
    setNeedsLanguageChoice(false);
    void persistLanguageToProfile(lang);
  }, []);

  const confirmFirstOpenLanguage = useCallback((lang: Language) => {
    setActiveLanguage(lang);
    setLanguageState(lang);
    persistLanguageLocal(lang);
    persistLanguageChosenFlag(true);
    setNeedsLanguageChoice(false);
    void persistLanguageToProfile(lang);
  }, []);

  const resetLanguageChoice = useCallback(() => {
    persistLanguageChosenFlag(false);
    setNeedsLanguageChoice(true);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => {
      const next: Language = prev === 'en' ? 'sw' : 'en';
      setActiveLanguage(next);
      persistLanguageLocal(next);
      void persistLanguageToProfile(next);
      return next;
    });
  }, []);

  const loadArea = useCallback(
    async (area: DictionaryArea) => {
      requestedAreasRef.current.add(area);
      await ensureLanguageLoaded(language, [area]);
    },
    [language]
  );

  const t = useCallback(
    (key: keyof Translations | (string & {}), params?: Record<string, string | number | null | undefined>): string => {
      void dictRev;
      return lookupLoadedTranslation(String(key), language, params);
    },
    [language, dictRev]
  );

  const boundGetTrustBadgeLabel = useCallback(
    (code?: DishTrustBadgeCode | string | null): string => getTrustBadgeLabel(code, language),
    [language]
  );

  const boundGetTrustBadgeExplanation = useCallback(
    (code?: DishTrustBadgeCode | string | null): string => getTrustBadgeExplanation(code, language),
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        needsLanguageChoice,
        setLanguage,
        confirmFirstOpenLanguage,
        resetLanguageChoice,
        toggleLanguage,
        loadArea,
        t,
        getTrustBadgeLabel: boundGetTrustBadgeLabel,
        getTrustBadgeExplanation: boundGetTrustBadgeExplanation,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export function formatItemCount(count: number, language: Language): string {
  if (language === 'sw') {
    return count === 1 ? 'kitu 1' : `vitu ${count}`;
  }
  return count === 1 ? '1 item' : `${count} items`;
}

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
