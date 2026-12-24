/**
 * Pure TypeScript font token definitions (Node/tsx-safe, zero react-native imports).
 * Native/Web font asset loading lives in lib/loadFonts.ts.
 */
const IS_NATIVE =
  typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const IS_WEB = !IS_NATIVE;
const WEB_FALLBACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const FontFamilies = {
  regular: IS_WEB
    ? `"PlusJakartaSans_400Regular", "Plus Jakarta Sans", ${WEB_FALLBACK}`
    : 'PlusJakartaSans_400Regular',
  medium: IS_WEB
    ? `"PlusJakartaSans_600SemiBold", "Plus Jakarta Sans", ${WEB_FALLBACK}`
    : 'PlusJakartaSans_600SemiBold',
  semiBold: IS_WEB
    ? `"PlusJakartaSans_600SemiBold", "Plus Jakarta Sans", ${WEB_FALLBACK}`
    : 'PlusJakartaSans_600SemiBold',
  bold: IS_WEB
    ? `"PlusJakartaSans_700Bold", "Plus Jakarta Sans", ${WEB_FALLBACK}`
    : 'PlusJakartaSans_700Bold',
  extraBold: IS_WEB
    ? `"PlusJakartaSans_800ExtraBold", "Plus Jakarta Sans", ${WEB_FALLBACK}`
    : 'PlusJakartaSans_800ExtraBold',
} as const;
