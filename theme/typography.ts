import type { TextStyle } from 'react-native';
import { Colors } from './colors';
import { FontFamilies } from './fonts';

const baseFont = FontFamilies.regular;
const mediumFont = FontFamilies.medium;
const semiBoldFont = FontFamilies.semiBold;
const boldFont = FontFamilies.bold;
const extraBoldFont = FontFamilies.extraBold;

export type CanonicalTypographyKey =
  | 'display'
  | 'title'
  | 'heading'
  | 'body'
  | 'label'
  | 'caption'
  | 'price';

export type SemanticTypographyKey =
  | CanonicalTypographyKey
  | 'displayLarge'
  | 'displayMedium'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bodyLarge'
  | 'bodyMedium'
  | 'bodySemiBold'
  | 'bodySmall'
  | 'labelLarge'
  | 'labelSmall'
  | 'priceLarge'
  | 'metadata';

export type LegacyTypographyKey =
  | 'Display'
  | 'H1'
  | 'H2'
  | 'H3'
  | 'Body'
  | 'BodyMedium'
  | 'BodySemiBold'
  | 'Caption'
  | 'CaptionMedium'
  | 'Label'
  | 'PriceLarge'
  | 'PriceMedium'
  | 'PriceSmall';

export type TypographyKey = SemanticTypographyKey | LegacyTypographyKey;

const semanticStyles: Record<SemanticTypographyKey, TextStyle> = {
  display: {
    fontFamily: extraBoldFont,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontFamily: extraBoldFont,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  heading: {
    fontFamily: extraBoldFont,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.3,
  },
  displayLarge: {
    fontFamily: extraBoldFont,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  displayMedium: {
    fontFamily: extraBoldFont,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  heading1: {
    fontFamily: extraBoldFont,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.3,
  },
  heading2: {
    fontFamily: extraBoldFont,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  heading3: {
    fontFamily: extraBoldFont,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  bodyLarge: {
    fontFamily: baseFont,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  body: {
    fontFamily: baseFont,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  bodyMedium: {
    fontFamily: mediumFont,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.textPrimary,
  },
  bodySemiBold: {
    fontFamily: semiBoldFont,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  bodySmall: {
    fontFamily: baseFont,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.textMuted,
  },
  caption: {
    fontFamily: boldFont,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  labelLarge: {
    fontFamily: extraBoldFont,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: 0.2,
  },
  label: {
    fontFamily: extraBoldFont,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  labelSmall: {
    fontFamily: extraBoldFont,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 0.3,
  },
  priceLarge: {
    fontFamily: extraBoldFont,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.brandInk,
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  price: {
    fontFamily: extraBoldFont,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '800',
    color: Colors.brandInk,
    fontVariant: ['tabular-nums'],
  },
  metadata: {
    fontFamily: baseFont,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
};

export const Typography: Record<TypographyKey, TextStyle> = {
  ...semanticStyles,

  // Legacy mappings for backward compatibility
  Display: semanticStyles.displayLarge,
  H1: semanticStyles.heading1,
  H2: semanticStyles.heading2,
  H3: semanticStyles.heading3,
  Body: semanticStyles.body,
  BodyMedium: {
    ...semanticStyles.body,
    fontWeight: '500',
    color: Colors.textPrimary,
  },
  BodySemiBold: {
    ...semanticStyles.body,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  Caption: semanticStyles.bodySmall,
  CaptionMedium: {
    ...semanticStyles.bodySmall,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  Label: semanticStyles.label,
  PriceLarge: semanticStyles.priceLarge,
  PriceMedium: semanticStyles.price,
  PriceSmall: {
    fontFamily: extraBoldFont,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
    color: Colors.brandInk,
    fontVariant: ['tabular-nums'],
  },
};
