/**
 * MloHub Centralized Color Tokens - Design System V2
 * 
 * Visual Personality: "MLOHUB — LOCAL PREMIUM"
 * Warm, premium, approachable, food-forward, locally relevant, modern.
 * 
 * Color Usage Rule:
 * 80-90% of screens remain neutral (ivory, white, ink, warm grays).
 * Accent colors (saffron, coral, botanical green, violet) are reserved for
 * CTAs, status, badges, progress, and highlights. Food imagery provides the color.
 */

import { BrandTokens, LightTokens } from './tokens';

export const Colors = {
  // --- Primary Brand Interaction Accent ---
  primary: BrandTokens.orange600,
  primaryDark: BrandTokens.orange700,
  primaryLight: BrandTokens.orangeTint,
  primaryMuted: BrandTokens.orangeTint,
  primaryOrange: BrandTokens.orange500,
  primaryOrangeDark: BrandTokens.orange600,
  primaryOrangeLight: BrandTokens.orangeTint,

  // --- Brand Ink & Dark Accents ---
  brandInk: LightTokens.ink,
  brandInkLight: LightTokens.inkSoft,
  brandInkDark: LightTokens.ink,

  // --- Backgrounds & Surfaces (Cream everywhere) ---
  warmIvory: LightTokens.canvas,
  background: LightTokens.canvas,
  surface: LightTokens.card,
  card: LightTokens.card,
  surfaceSecondary: LightTokens.fill,
  surfaceElevated: LightTokens.card,

  // --- Highlights & Accents ---
  // Highlight: Saffron / Muted Gold
  saffron: '#D4A348',
  saffronLight: '#FDF7ED',
  saffronDark: '#B8872D',

  // Food Action Accent: Restrained Coral / Paprika
  coralAccent: '#C8482A',
  foodAction: '#C8482A',
  coralLight: '#FDF0ED',
  coralDark: '#A8371C',
  accent: '#C8482A',             // Mapped to food action accent
  accentDark: '#A8371C',
  accentLight: '#FDF0ED',

  // Custom Meals Domain Accent: Subtle Muted Violet
  mutedViolet: '#6C5CE7',
  violetLight: '#F3F0FC',
  violetDark: '#5646C7',

  // --- Status & Semantics ---
  // Success / Open / Verified: Botanical Green
  botanicalGreen: '#246B39',
  botanicalGreenLight: '#EAF4EE',
  success: '#246B39',
  successLight: '#EAF4EE',

  // Warning / Busy: Amber
  warning: '#D97706',
  warningLight: '#FEF3C7',
  warningDark: '#B45309',

  // Error: Warm accessible red
  error: '#C53030',
  errorLight: '#FDEEEE',
  errorDark: '#9B2C2C',

  // Info: Controlled muted blue
  info: '#2B6CB0',
  infoLight: '#EFF6FF',
  infoDark: '#1E4E8C',

  // --- Text Hierarchy ---
  text: LightTokens.ink,
  textPrimary: LightTokens.ink,
  textSecondary: LightTokens.inkSoft,
  textTertiary: LightTokens.muted,
  muted: LightTokens.muted,
  textMuted: LightTokens.muted,
  subtle: LightTokens.muted,
  textInverse: '#FFFFFF',
  textOnPrimary: '#FFFFFF',

  // Backward compatibility alias for lime
  lime: '#FDF7ED',

  // --- Borders & Dividers ---
  border: '#E2DFD7',             // Warm subtle border
  borderLight: '#ECE9E2',        // Very light warm border
  borderFocus: '#142033',

  // --- Interactive State Overlays ---
  disabled: '#CBD5E0',
  disabledSurface: '#E2E8F0',
  disabledText: '#A0AEC0',
  overlay: 'rgba(20, 32, 51, 0.55)',

  // --- Pure Constants ---
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',
} as const;

export type ColorToken = keyof typeof Colors;
