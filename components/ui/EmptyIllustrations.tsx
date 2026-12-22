import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Icon, resolveIconName } from './Icon';

export type EmptyIllustrationKind = 'no-results' | 'no-orders' | 'offline' | 'error';

export interface EmptyIllustrationProps {
  kind: EmptyIllustrationKind;
  size?: number;
}

/**
 * Original MloHub brand-coloured layered illustrations for empty & error states (Prompt P2-6).
 */
export const EmptyIllustration: React.FC<EmptyIllustrationProps> = ({ kind, size = 96 }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const palette =
    kind === 'offline'
      ? { ring: colors.warningSoft, core: colors.warning, badgeIcon: 'wifi-outline' as const, mainIcon: 'cloud-offline-outline' as const }
      : kind === 'error'
      ? { ring: colors.dangerSoft, core: colors.danger, badgeIcon: 'refresh-outline' as const, mainIcon: 'alert-circle-outline' as const }
      : kind === 'no-orders'
      ? { ring: colors.primarySoft, core: colors.primary, badgeIcon: 'sparkles-outline' as const, mainIcon: 'bag-handle-outline' as const }
      : { ring: colors.primarySoft, core: colors.primary, badgeIcon: 'restaurant-outline' as const, mainIcon: 'search-outline' as const };

  return (
    <View
      style={[
        styles.outer,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.ring,
        },
      ]}
      accessible={false}
    >
      <View
        style={[
          styles.inner,
          {
            width: Math.round(size * 0.68),
            height: Math.round(size * 0.68),
            borderRadius: Math.round(size * 0.34),
            borderColor: palette.core,
          },
        ]}
      >
        <Icon name={resolveIconName(String(palette.mainIcon))} size={Math.round(size * 0.36)} color={palette.core} />
      </View>
      <View style={[styles.accentDot, { backgroundColor: palette.core }]}>
        <Icon name={resolveIconName(String(palette.badgeIcon))} size={13} color={colors.onPrimary} />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    outer: {
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    inner: {
      backgroundColor: colors.card,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accentDot: {
      position: 'absolute',
      right: 4,
      bottom: 4,
      width: 26,
      height: 26,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.card,
    },
  });
