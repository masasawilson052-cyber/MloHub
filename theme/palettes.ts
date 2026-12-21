/**
 * MloHub Unified Semantic Theme Palettes (UI-01)
 *
 * Built from raw tokens in `theme/tokens.ts`:
 * - Light Mode ("cream everywhere"): warm cream canvas (#F7F1E8), soft cream cards (#FFFBF5),
 *   warm fills (#F0E8DC), espresso ink (#14110F), muted (#6B645E), and WCAG-AA orange (#C93C0C).
 * - Dark Mode: deep graphite (#0F0F10), raised charcoal cards (#1A1A1C / #1E1E21),
 *   warm off-white text (#F5F2EE), and high-contrast orange (#FF6B35 with #14110F ink on it).
 */
import { BrandTokens, DarkTokens, LightTokens } from './tokens';

export type ThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface ThemeColors {
  // Application shell
  appBackground: string;
  sidebarBackground: string;
  topbarBackground: string;

  // Surfaces
  surface: string;
  surfaceRaised: string;
  surfaceMuted: string;
  surfaceInteractive: string;
  surfaceHover: string;

  // Cards
  card: string;
  cardElevated: string;

  // Borders
  border: string;
  borderStrong: string;
  divider: string;

  // Typography
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  // Inputs
  inputBackground: string;
  inputBorder: string;
  inputPlaceholder: string;

  // Brand
  primary: string;
  primaryHover: string;
  primaryPressed: string;
  primaryCta: string;
  primarySoft: string;

  // Semantic
  success: string;
  successSoft: string;

  warning: string;
  warningSoft: string;

  danger: string;
  dangerSoft: string;

  info: string;
  infoSoft: string;

  // Focus
  focusRing: string;

  // Overlays
  overlay: string;
  modalBackdrop: string;

  // Navigation
  navActiveBackground: string;
  navActiveText: string;
  navText: string;
  navHover: string;

  // Charts / analytics
  chartGrid: string;

  // Brand gradient
  primaryGradientStart: string;
  primaryGradientEnd: string;
  onPrimary: string;

  // Compatibility & domain aliases for seamless portal theming
  background: string;
  surfaceElevated: string;
  surfaceSecondary: string;
  creamSurface: string;
  warmIvory: string;
  sidebar: string;
  borderLight: string;
  borderFocus: string;
  text: string;
  textTertiary: string;
  muted: string;
  subtle: string;
  textOnPrimary: string;
  primaryDark: string;
  primaryLight: string;
  primaryMuted: string;
  primaryOrange: string;
  primaryOrangeDark: string;
  primaryOrangeLight: string;
  brandInk: string;
  brandInkLight: string;
  brandInkDark: string;
  saffron: string;
  saffronLight: string;
  saffronDark: string;
  coralAccent: string;
  foodAction: string;
  coralLight: string;
  coralDark: string;
  accent: string;
  accentDark: string;
  accentLight: string;
  mutedViolet: string;
  violetLight: string;
  violetDark: string;
  botanicalGreen: string;
  botanicalGreenLight: string;
  successLight: string;
  warningLight: string;
  warningDark: string;
  error: string;
  errorLight: string;
  errorDark: string;
  infoLight: string;
  infoDark: string;
  lime: string;
  disabled: string;
  disabledSurface: string;
  disabledText: string;
  inputBg: string;
  badgeBg: string;
  white: string;
  black: string;
  transparent: string;
}

export const lightColors: ThemeColors = {
  // Application shell
  appBackground: LightTokens.canvas,
  sidebarBackground: LightTokens.card,
  topbarBackground: LightTokens.card,

  // Surfaces
  surface: LightTokens.card,
  surfaceRaised: LightTokens.card,
  surfaceMuted: LightTokens.fill,
  surfaceInteractive: LightTokens.fill,
  surfaceHover: LightTokens.fillHover,

  // Cards
  card: LightTokens.card,
  cardElevated: LightTokens.card,

  // Borders
  border: LightTokens.line,
  borderStrong: LightTokens.lineStrong,
  divider: LightTokens.lineSoft,

  // Typography (WCAG AA >= 4.5:1 on canvas & card)
  textPrimary: LightTokens.ink,
  textSecondary: LightTokens.inkSoft,
  textMuted: LightTokens.muted,
  textInverse: '#FFFFFF',

  // Inputs
  inputBackground: LightTokens.card,
  inputBorder: LightTokens.line,
  inputPlaceholder: LightTokens.muted,

  // Brand
  primary: BrandTokens.orange600,
  primaryHover: BrandTokens.orange700,
  primaryPressed: BrandTokens.orange800,
  primaryCta: BrandTokens.orange600,
  primarySoft: BrandTokens.orangeTint,

  // Semantic (WCAG AA >= 4.5:1 on canvas & card)
  success: LightTokens.success,
  successSoft: LightTokens.successSoft,

  warning: LightTokens.warning,
  warningSoft: LightTokens.warningSoft,

  danger: LightTokens.danger,
  dangerSoft: LightTokens.dangerSoft,

  info: LightTokens.info,
  infoSoft: LightTokens.infoSoft,

  // Focus
  focusRing: 'rgba(201,60,12,0.45)',

  // Overlays
  overlay: 'rgba(20,17,15,0.45)',
  modalBackdrop: 'rgba(20,17,15,0.45)',

  // Navigation
  navActiveBackground: BrandTokens.orangeTint,
  navActiveText: BrandTokens.orange700,
  navText: LightTokens.muted,
  navHover: LightTokens.fillHover,

  // Charts / analytics
  chartGrid: LightTokens.lineSoft,

  // Brand gradient
  primaryGradientStart: BrandTokens.orange600,
  primaryGradientEnd: BrandTokens.orange500,
  onPrimary: '#FFFFFF',

  // Compatibility & domain aliases
  background: LightTokens.canvas,
  surfaceElevated: LightTokens.card,
  surfaceSecondary: LightTokens.fill,
  creamSurface: LightTokens.canvas,
  warmIvory: LightTokens.canvas,
  sidebar: LightTokens.card,
  borderLight: LightTokens.line,
  borderFocus: BrandTokens.orange600,
  text: LightTokens.ink,
  textTertiary: LightTokens.muted,
  muted: LightTokens.muted,
  subtle: LightTokens.muted,
  textOnPrimary: '#FFFFFF',
  primaryDark: BrandTokens.orange700,
  primaryLight: BrandTokens.orangeTint,
  primaryMuted: BrandTokens.orangeTint,
  primaryOrange: BrandTokens.orange500,
  primaryOrangeDark: BrandTokens.orange600,
  primaryOrangeLight: BrandTokens.orangeTint,
  brandInk: LightTokens.ink,
  brandInkLight: LightTokens.inkSoft,
  brandInkDark: LightTokens.ink,
  saffron: '#9A6700',
  saffronLight: LightTokens.warningSoft,
  saffronDark: '#7A5100',
  coralAccent: BrandTokens.orange600,
  foodAction: BrandTokens.orange600,
  coralLight: BrandTokens.orangeTint,
  coralDark: BrandTokens.orange700,
  accent: BrandTokens.orange600,
  accentDark: BrandTokens.orange700,
  accentLight: BrandTokens.orangeTint,
  mutedViolet: '#5B4BC4',
  violetLight: '#F0EEFC',
  violetDark: '#4738A8',
  botanicalGreen: LightTokens.success,
  botanicalGreenLight: LightTokens.successSoft,
  successLight: LightTokens.successSoft,
  warningLight: LightTokens.warningSoft,
  warningDark: LightTokens.warning,
  error: LightTokens.danger,
  errorLight: LightTokens.dangerSoft,
  errorDark: '#9E0B22',
  infoLight: LightTokens.infoSoft,
  infoDark: '#174884',
  lime: LightTokens.warningSoft,
  disabled: LightTokens.lineStrong,
  disabledSurface: LightTokens.fill,
  disabledText: LightTokens.muted,
  inputBg: LightTokens.card,
  badgeBg: LightTokens.fill,
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',
};

export const darkColors: ThemeColors = {
  // Application shell
  appBackground: DarkTokens.bg,
  sidebarBackground: DarkTokens.raised,
  topbarBackground: DarkTokens.raised2,

  // Surfaces
  surface: DarkTokens.raised,
  surfaceRaised: DarkTokens.raised,
  surfaceMuted: DarkTokens.fill,
  surfaceInteractive: DarkTokens.fill,
  surfaceHover: DarkTokens.fillHover,

  // Cards
  card: DarkTokens.raised,
  cardElevated: DarkTokens.raised2,

  // Borders
  border: DarkTokens.line,
  borderStrong: DarkTokens.lineStrong,
  divider: DarkTokens.lineSoft,

  // Typography
  textPrimary: DarkTokens.text,
  textSecondary: DarkTokens.textSoft,
  textMuted: DarkTokens.muted,
  textInverse: LightTokens.ink,

  // Inputs
  inputBackground: DarkTokens.raised,
  inputBorder: DarkTokens.line,
  inputPlaceholder: DarkTokens.muted,

  // Brand
  primary: DarkTokens.primary,
  primaryHover: DarkTokens.accent,
  primaryPressed: DarkTokens.primaryPressed,
  primaryCta: DarkTokens.primary,
  primarySoft: DarkTokens.orangeTint,

  // Semantic
  success: DarkTokens.success,
  successSoft: DarkTokens.successSoft,

  warning: DarkTokens.warning,
  warningSoft: DarkTokens.warningSoft,

  danger: DarkTokens.danger,
  dangerSoft: DarkTokens.dangerSoft,

  info: DarkTokens.info,
  infoSoft: DarkTokens.infoSoft,

  // Focus
  focusRing: 'rgba(255,107,53,0.55)',

  // Overlays
  overlay: 'rgba(0,0,0,0.6)',
  modalBackdrop: 'rgba(0,0,0,0.6)',

  // Navigation
  navActiveBackground: DarkTokens.orangeTint,
  navActiveText: DarkTokens.accent,
  navText: DarkTokens.muted,
  navHover: DarkTokens.fillHover,

  // Charts / analytics
  chartGrid: DarkTokens.lineSoft,

  // Brand gradient
  primaryGradientStart: DarkTokens.primary,
  primaryGradientEnd: DarkTokens.accent,
  onPrimary: LightTokens.ink,

  // Compatibility & domain aliases
  background: DarkTokens.bg,
  surfaceElevated: DarkTokens.raised,
  surfaceSecondary: DarkTokens.fill,
  creamSurface: DarkTokens.raised,
  warmIvory: DarkTokens.bg,
  sidebar: DarkTokens.raised,
  borderLight: DarkTokens.line,
  borderFocus: DarkTokens.primary,
  text: DarkTokens.text,
  textTertiary: DarkTokens.muted,
  muted: DarkTokens.muted,
  subtle: DarkTokens.muted,
  textOnPrimary: LightTokens.ink,
  primaryDark: DarkTokens.accent,
  primaryLight: DarkTokens.orangeTint,
  primaryMuted: DarkTokens.orangeTint,
  primaryOrange: BrandTokens.orange500,
  primaryOrangeDark: DarkTokens.primary,
  primaryOrangeLight: DarkTokens.orangeTint,
  brandInk: DarkTokens.text,
  brandInkLight: DarkTokens.textSoft,
  brandInkDark: '#FFFFFF',
  saffron: DarkTokens.warning,
  saffronLight: DarkTokens.warningSoft,
  saffronDark: '#FCD34D',
  coralAccent: DarkTokens.primary,
  foodAction: DarkTokens.primary,
  coralLight: DarkTokens.orangeTint,
  coralDark: DarkTokens.accent,
  accent: DarkTokens.accent,
  accentDark: DarkTokens.primaryPressed,
  accentLight: DarkTokens.orangeTint,
  mutedViolet: '#A78BFA',
  violetLight: 'rgba(167,139,250,0.16)',
  violetDark: '#C4B5FD',
  botanicalGreen: DarkTokens.success,
  botanicalGreenLight: DarkTokens.successSoft,
  successLight: DarkTokens.successSoft,
  warningLight: DarkTokens.warningSoft,
  warningDark: DarkTokens.warning,
  error: DarkTokens.danger,
  errorLight: DarkTokens.dangerSoft,
  errorDark: '#FCA5A5',
  infoLight: DarkTokens.infoSoft,
  infoDark: '#93C5FD',
  lime: DarkTokens.warningSoft,
  disabled: DarkTokens.lineStrong,
  disabledSurface: DarkTokens.fill,
  disabledText: DarkTokens.muted,
  inputBg: DarkTokens.raised,
  badgeBg: DarkTokens.fill,
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',
};

export const THEME_STORAGE_KEY = 'mlohub_theme_mode';
export const LEGACY_ADMIN_THEME_KEY = 'mlohub_admin_theme_mode';

export function isValidThemeMode(val: unknown): val is ThemeMode {
  return val === 'LIGHT' || val === 'DARK' || val === 'SYSTEM';
}

export function resolveThemeMode(
  mode: ThemeMode,
  systemScheme?: 'light' | 'dark' | null
): 'LIGHT' | 'DARK' {
  if (mode === 'LIGHT') return 'LIGHT';
  if (mode === 'DARK') return 'DARK';
  return systemScheme === 'dark' ? 'DARK' : 'LIGHT';
}

export function resolveThemeColors(
  mode: ThemeMode,
  systemScheme?: 'light' | 'dark' | null
): ThemeColors {
  return resolveThemeMode(mode, systemScheme) === 'DARK' ? darkColors : lightColors;
}

export function computeNextToggledMode(
  mode: ThemeMode,
  systemScheme?: 'light' | 'dark' | null
): 'LIGHT' | 'DARK' {
  const currentResolved = resolveThemeMode(mode, systemScheme);
  return currentResolved === 'DARK' ? 'LIGHT' : 'DARK';
}

export interface StorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export async function migrateAndLoadThemePreference(
  storage: StorageLike
): Promise<ThemeMode> {
  try {
    const saved = await storage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeMode(saved)) {
      return saved;
    }

    const legacy = await storage.getItem(LEGACY_ADMIN_THEME_KEY);
    if (isValidThemeMode(legacy)) {
      await storage.setItem(THEME_STORAGE_KEY, legacy);
      try {
        await storage.removeItem(LEGACY_ADMIN_THEME_KEY);
      } catch {
        // Non-fatal cleanup
      }
      return legacy;
    }
  } catch (e) {
    console.warn('Failed to load or migrate theme preference:', e);
  }
  return 'SYSTEM';
}

