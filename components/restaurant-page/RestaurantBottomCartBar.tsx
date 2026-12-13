import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatNumber } from '../../utils/format';

export const RESTAURANT_CART_BAR_HEIGHT = 68;

export interface RestaurantBottomCartBarProps {
  itemCount: number;
  subtotalTzs: number;
  onPress: () => void;
}

export const RestaurantBottomCartBar: React.FC<RestaurantBottomCartBarProps> = ({
  itemCount,
  subtotalTzs,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (itemCount <= 0) return null;

  const unit = itemCount === 1 ? t('restPageItemSingular') : t('restPageItemPlural');
  const label = t('restPageViewCartBar')
    .replace('{count}', String(itemCount))
    .replace('{unit}', unit)
    .replace('{total}', formatNumber(subtotalTzs));

  return (
    <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Spacing.sm) }]}>
      <TouchableOpacity
        style={styles.barButton}
        onPress={onPress}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View style={styles.leftRow}>
          <Ionicons name="cart-outline" size={20} color={colors.onPrimary} />
          <Text style={styles.barText} numberOfLines={1}>
            {label}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.onPrimary} />
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    dock: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.background,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      zIndex: 40,
    },
    barButton: {
      maxWidth: 1200,
      width: '100%',
      alignSelf: 'center',
      minHeight: 50,
      borderRadius: Radii.full,
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    leftRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      flex: 1,
    },
    barText: {
      ...Typography.bodySemiBold,
      color: colors.onPrimary,
      flexShrink: 1,
    },
  });
