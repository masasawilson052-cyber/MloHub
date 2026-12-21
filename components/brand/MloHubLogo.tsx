import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { BrandTokens, DarkTokens, LightTokens } from '../../theme/tokens';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export type MloHubLogoVariant = 'wordmark' | 'mark' | 'app-icon';
export type MloHubLogoTone = 'auto' | 'orange' | 'ink' | 'white';

export interface MloHubLogoProps {
  variant?: MloHubLogoVariant;
  tone?: MloHubLogoTone;
  height?: number;
  partner?: boolean;
  decorative?: boolean;
  style?: StyleProp<ViewStyle>;
}

const WORDMARK_ASPECT = 258.1 / 86;

export const MloHubLogo: React.FC<MloHubLogoProps> = ({
  variant = 'wordmark',
  tone = 'auto',
  height,
  partner = false,
  decorative = false,
  style,
}) => {
  const { isDark, colors } = useTheme();
  const { t } = useLanguage();
  const orangeBrand = BrandTokens.orange500;
  const inkBrand = LightTokens.ink;
  const whiteBrand = colors.white;
  const label = partner ? 'MloHub Partner' : 'MloHub';
  const a11yProps = decorative
    ? {
        accessible: false,
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants' as const,
      }
    : {
        accessible: true,
        accessibilityRole: 'image' as const,
        accessibilityLabel: label,
      };

  const resolvedHeight = height ?? (variant === 'wordmark' ? 28 : 40);

  if (variant === 'mark') {
    const bg = partner ? inkBrand : orangeBrand;
    const forkStroke = partner ? orangeBrand : whiteBrand;
    const plateStroke = whiteBrand;
    return (
      <View style={[styles.wrap, style]} {...a11yProps}>
        <Svg width={resolvedHeight} height={resolvedHeight} viewBox="0 0 100 100">
          <Rect width="100" height="100" rx="22" fill={bg} />
          <G transform="translate(-27.89 44.77) scale(1.0460)">
            <Path
              d="M47.555 -19.27 V-11 Q47.555 -5 57.5 -5 Q67.445 -5 67.445 -11 V-19.27 M57.5 -19.27 V-5"
              fill="none"
              stroke={forkStroke}
              strokeWidth={5.46}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d="M57.5 -7 V25.5"
              stroke={forkStroke}
              strokeWidth={13}
              strokeLinecap="round"
            />
            <Circle
              cx={87.3}
              cy={15.2}
              r={11.99}
              fill="none"
              stroke={plateStroke}
              strokeWidth={9.62}
            />
          </G>
        </Svg>
      </View>
    );
  }

  if (variant === 'app-icon') {
    const bg = partner ? inkBrand : orangeBrand;
    const mStroke = partner ? orangeBrand : inkBrand;
    const forkStroke = partner ? orangeBrand : whiteBrand;
    const plateStroke = whiteBrand;
    return (
      <View style={[styles.wrap, style]} {...a11yProps}>
        <Svg width={resolvedHeight} height={resolvedHeight} viewBox="0 0 100 100">
          <Rect width="100" height="100" rx="22" fill={bg} />
          <G transform="translate(12.94 46.20) scale(0.7595)">
            <Path
              d="M0 25.5 V16.0 A9.5 9.5 0 0 1 19 16.0 V25.5 M19 16.0 A9.5 9.5 0 0 1 38 16.0 V25.5"
              fill="none"
              stroke={mStroke}
              strokeWidth={13}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d="M47.555 -19.27 V-11 Q47.555 -5 57.5 -5 Q67.445 -5 67.445 -11 V-19.27 M57.5 -19.27 V-5"
              fill="none"
              stroke={forkStroke}
              strokeWidth={5.46}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d="M57.5 -7 V25.5"
              stroke={forkStroke}
              strokeWidth={13}
              strokeLinecap="round"
            />
            <Circle
              cx={87.3}
              cy={15.2}
              r={11.99}
              fill="none"
              stroke={plateStroke}
              strokeWidth={9.62}
            />
          </G>
        </Svg>
      </View>
    );
  }

  // wordmark
  const width = Math.round(resolvedHeight * WORDMARK_ASPECT);
  const showOrangeTile = tone === 'orange';
  const textStroke =
    tone === 'white'
      ? whiteBrand
      : tone === 'ink'
      ? inkBrand
      : tone === 'orange'
      ? inkBrand
      : isDark
      ? DarkTokens.text
      : LightTokens.ink;
  const accentStroke =
    tone === 'white' || tone === 'orange' ? whiteBrand : orangeBrand;

  return (
    <View style={[styles.wordmarkRow, style]} {...a11yProps}>
      <Svg width={width} height={resolvedHeight} viewBox="-22.5 -38 258.1 86">
        {showOrangeTile ? (
          <Rect x="-22.5" y="-38" width="258.1" height="86" rx="16" fill={orangeBrand} />
        ) : null}
        <Path
          d="M0 25.5 V16.0 A9.5 9.5 0 0 1 19 16.0 V25.5 M19 16.0 A9.5 9.5 0 0 1 38 16.0 V25.5 M117.1 -15.5 V25.5 M117.1 16.0 A9.5 9.5 0 0 1 136.1 16.0 V25.5 M155.6 6.5 V16.0 A9.5 9.5 0 0 0 174.6 16.0 M174.6 6.5 V25.5 M194.1 -15.5 V25.5"
          fill="none"
          stroke={textStroke}
          strokeWidth={13}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle
          cx={203.6}
          cy={16.0}
          r={9.5}
          fill="none"
          stroke={textStroke}
          strokeWidth={13}
        />
        <Path
          d="M47.555 -19.27 V-11 Q47.555 -5 57.5 -5 Q67.445 -5 67.445 -11 V-19.27 M57.5 -19.27 V-5"
          fill="none"
          stroke={accentStroke}
          strokeWidth={5.46}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M57.5 -7 V25.5"
          stroke={accentStroke}
          strokeWidth={13}
          strokeLinecap="round"
        />
        <Circle
          cx={87.3}
          cy={15.2}
          r={11.99}
          fill="none"
          stroke={accentStroke}
          strokeWidth={9.62}
        />
      </Svg>
      {partner ? (
        <View style={[styles.partnerPill, { backgroundColor: inkBrand }]}>
          <Text style={[styles.partnerText, { color: whiteBrand }]}>{t('commonPartnerBadge')}</Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  partnerPill: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  partnerText: {
    ...Typography.caption,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});
