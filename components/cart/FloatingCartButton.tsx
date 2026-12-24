import { Typography } from '../../theme/typography';
import React, { useEffect, useMemo, useRef } from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  View,
  Platform,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useCart } from '../../context/CartContext';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { Spacing } from '../../theme/spacing';
import { Shadows } from '../../theme/shadows';
import { PriceText } from '../ui/PriceText';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Icon } from '../ui/Icon';

export const CART_BAR_BASE_HEIGHT = 56;

export interface FloatingCartButtonProps {
  showWhenEmpty?: boolean;
  bottomOffset?: number;
  inlineInAccessory?: boolean;
}

export const FloatingCartButton: React.FC<FloatingCartButtonProps> = ({
  bottomOffset,
  inlineInAccessory = false,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(
    () => createStyles(colors, bottomOffset),
    [colors, bottomOffset]
  );
  const { totalItems, subtotalTzs, setIsCartOpen } = useCart();
  const { registerCartTarget, pulseVersion } = useCartInteraction();

  const cartTargetRef = useRef<View | null>(null);
  const pulseScale = useSharedValue(1);
  const lastPulseRef = useRef(pulseVersion);

  const isVisible = totalItems > 0;

  useEffect(() => {
    if (!isVisible) return;
    const unregister = registerCartTarget(cartTargetRef);
    return unregister;
  }, [isVisible, registerCartTarget]);

  useEffect(() => {
    if (pulseVersion > lastPulseRef.current) {
      lastPulseRef.current = pulseVersion;
      pulseScale.value = withSequence(
        withSpring(1.14, { damping: 10, stiffness: 260 }),
        withSpring(1, { damping: 12, stiffness: 220 })
      );
    }
  }, [pulseVersion, pulseScale]);

  const animatedPulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  if (!isVisible) {
    return null;
  }

  const barLabel = t('cartViewCartBar', { count: formatItemCount(totalItems, language) });

  return (
    <View
      style={inlineInAccessory ? styles.inlineAnchorWrapper : styles.anchorWrapper}
      pointerEvents="box-none"
    >
      <View style={styles.dockRow} pointerEvents="box-none">
        <TouchableOpacity
          style={styles.summaryPanel}
          onPress={() => setIsCartOpen(true)}
          activeOpacity={0.9}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel={`${barLabel}, ${subtotalTzs} TZS`}
        >
          <View style={styles.summaryLeft}>
            <Animated.View style={animatedPulseStyle}>
              <View ref={cartTargetRef} collapsable={false} style={styles.countCircle}>
                <Text style={styles.countCircleText}>{totalItems}</Text>
              </View>
            </Animated.View>
            <Text style={styles.viewCartText} numberOfLines={1}>
              {barLabel}
            </Text>
          </View>

          <View style={styles.summaryRight}>
            <PriceText
              amountTzs={subtotalTzs}
              size="sm"
              color={colors.onPrimary}
              style={styles.price}
            />
            <Icon
              name="chevronRight"
              size={16}
              color={colors.onPrimary}
              style={styles.arrow}
            />
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, bottomOffset?: number) => {
  const styles = createStylesBase(colors, bottomOffset);
  return {
    ...styles,
    inlineAnchorWrapper: {
      width: '100%' as const,
      alignItems: 'center' as const,
    },
  };
};

const createStylesBase = (colors: ThemeColors, bottomOffset?: number) => {
  const resolvedBottom =
    typeof bottomOffset === 'number'
      ? bottomOffset
      : Platform.OS === 'ios'
      ? 95
      : 75;

  return StyleSheet.create({
    anchorWrapper: {
      position: 'absolute',
      bottom: resolvedBottom,
      left: Spacing.md,
      right: Spacing.md,
      zIndex: 99,
      alignItems: 'flex-end',
    },
    dockRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      width: '100%',
      maxWidth: 600,
    },
    summaryPanel: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.primary,
      borderRadius: 16,
      paddingHorizontal: Spacing.md,
      height: 56,
      ...Shadows.md,
    },
    summaryLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
      gap: Spacing.sm,
    },
    countCircle: {
      minWidth: 26,
      height: 26,
      borderRadius: 13,
      paddingHorizontal: 6,
      backgroundColor: 'rgba(255,255,255,0.22)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    countCircleText: {
      color: colors.onPrimary,
      fontWeight: '800',
      fontSize: Typography.caption.fontSize,
    },
    viewCartText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: Typography.body.fontSize,
    },
    summaryRight: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    price: {
      fontWeight: '700',
    },
    arrow: {
      marginLeft: 6,
    },
    cartIconAnchor: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primaryDark,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      ...Shadows.md,
    },
    emptyStatusDot: {
      position: 'absolute',
      top: 11,
      right: 11,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.accent,
      borderWidth: 1.5,
      borderColor: colors.primaryDark,
    },
    cartCountBadge: {
      position: 'absolute',
      top: -4,
      right: -4,
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: 5,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: colors.primaryDark,
    },
    countText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: Typography.caption.fontSize,
    },
  });
};
