export type SupportedDeviceLanguage = 'sw' | 'en';

/**
 * Resolve initial app language from a BCP-47 locale tag (e.g. 'sw-TZ', 'sw', 'en-US').
 * Defaults to 'sw' when the primary language subtag is Swahili, otherwise 'en'.
 */
export function resolveInitialDeviceLanguage(localeTag?: string | null): SupportedDeviceLanguage {
  if (!localeTag || typeof localeTag !== 'string') return 'en';
  const primary = localeTag.trim().toLowerCase().split(/[-_]/)[0];
  return primary === 'sw' ? 'sw' : 'en';
}

/**
 * Read the device's primary locale using expo-localization lazily so Node/tsx
 * unit tests can import pure helpers without loading native modules.
 */
export function getDeviceLocaleLanguage(): SupportedDeviceLanguage {
  try {
    const localization = require('expo-localization') as {
      getLocales?: () => Array<{ languageCode?: string | null; languageTag?: string | null }>;
    };
    const locales = localization?.getLocales?.();
    const first = Array.isArray(locales) && locales.length > 0 ? locales[0] : null;
    const tag = first?.languageCode || first?.languageTag || null;
    return resolveInitialDeviceLanguage(tag);
  } catch {
    return 'en';
  }
}
