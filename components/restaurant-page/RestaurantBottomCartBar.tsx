import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useCartInteractionContext } from '../../context/CartInteractionContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';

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
  const { registerCartTarget, pulseVersion } = useCartInteractionContext();
  const reducedMotion = useReducedMotion();
  const targetRef = useRef<View | null>(null);
  const bumpScale = useRef(new Animated.Value(1)).current;
  const styles = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    const unregister = registerCartTarget(targetRef);
    return () => {
      unregister();
    };
  }, [registerCartTarget]);

  useEffect(() => {
    if (pulseVersion <= 0 || reducedMotion) return;
    Animated.sequence([
      Animated.timing(bumpScale, { toValue: 1.18, duration: 90, useNativeDriver: true }),
      Animated.timing(bumpScale, { toValue: 1, duration: 120, useNativeDriver: true }),
    ]).start();
  }, [pulseVersion, reducedMotion, bumpScale]);

  if (itemCount <= 0) return null;

  const totalStr = formatTzs(subtotalTzs);
  const label = t('restPageViewCartCompact')
    .replace('{count}', String(itemCount))
    .replace('{total}', totalStr);

  return (
    <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Spacing.sm) }]}>
      <TouchableOpacity
        style={styles.barButton}
        onPress={onPress}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Animated.View ref={targetRef} style={[styles.countCircle, { transform: [{ scale: bumpScale }] }]}>
          <Text style={styles.countText}>{itemCount}</Text>
        </Animated.View>
        <Text style={styles.barLabel} numberOfLines={1}>
          {t('restPageViewCartCompact').split('·')[1]?.trim() || 'View cart'}
        </Text>
        <View style={styles.rightWrap}>
          <Text style={styles.priceText}>{totalStr}</Text>
          <Icon name="chevronRight" size={16} color={colors.onPrimary} />
        </View>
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
      backgroundColor: colors.appBackground,
      borderTopWidth: StyleSheet.hairlineWidth,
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
      paddingHorizontal: Spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    countCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.white,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countText: {
      ...Typography.label,
      color: colors.primary,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    barLabel: {
      ...Typography.bodySemiBold,
      color: colors.onPrimary,
      flex: 1,
    },
    rightWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    priceText: {
      ...Typography.bodySemiBold,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
  });
