/**
 * Pure TypeScript raw design tokens (no React Native imports).
 * Single source of truth for MloHub's cream light mode, dark mode,
 * WCAG-AA-verified orange, radii, spacing, shadows, and motion.
 */

export const BrandTokens = {
  orange500: '#FF5A1F', // Logo and large brand areas only (never under text)
  orange600: '#C93C0C', // Buttons with white text, orange text, and links (>= 4.5:1 on cream & cards)
  orange700: '#B23509', // Pressed state, text on orange tint
  orange800: '#9E2F08', // Pressed on dark tint
  orangeTint: '#FFEDE3', // Selected tab background, soft highlights
} as const;

export const LightTokens = {
  canvas: '#F7F1E8',
  card: '#FFFBF5',
  fill: '#F0E8DC',
  fillHover: '#EBE2D4',
  line: '#E9DFD1',
  lineSoft: '#EFE6DA',
  lineStrong: '#D9CCBA',
  ink: '#14110F',
  inkSoft: '#3C3632',
  muted: '#6B645E',
  success: '#08733C',
  successSoft: '#E4F2E8',
  warning: '#9A4708',
  warningSoft: '#FCEFD9',
  danger: '#C8102E',
  dangerSoft: '#FBE6E8',
  info: '#1F5FAD',
  infoSoft: '#E6EEF8',
} as const;

export const DarkTokens = {
  bg: '#0F0F10',
  raised: '#1A1A1C',
  raised2: '#1E1E21',
  fill: '#2A2724',
  fillHover: '#33302C',
  line: '#2E2B29',
  lineSoft: '#262321',
  lineStrong: '#3A3633',
  text: '#F5F2EE',
  textSoft: '#D8D2CB',
  muted: '#A39C95',
  primary: '#FF6B35',
  primaryPressed: '#E85A26',
  accent: '#FF8A5C',
  orangeTint: '#3A1E12',
  success: '#5FD38D',
  successSoft: '#10301F',
  warning: '#F5B454',
  warningSoft: '#3A2A10',
  danger: '#FF6B7D',
  dangerSoft: '#3A1418',
  info: '#60A5FA',
  infoSoft: '#15253E',
} as const;

export const TokenRadii = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  pill: 9999,
} as const;

export const TokenSpacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  '2xl': 32,
  '3xl': 40,
  '4xl': 48,
} as const;

export const TokenShadows = {
  card: '0 1px 2px rgba(20,17,15,0.06)',
  floating: '0 10px 30px rgba(20,17,15,0.16)',
  sheet: '0 -4px 20px rgba(20,17,15,0.12)',
} as const;

export const TokenMotion = {
  fast: 150,
  normal: 250,
  slow: 350,
} as const;
