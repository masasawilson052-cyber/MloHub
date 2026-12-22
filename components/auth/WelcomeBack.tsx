import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';

export interface WelcomeBackProps {
  name: string;
  cartRestaurantName?: string | null;
  cartItemCount?: number;
  cartTotalTzs?: number;
  onContinue: () => void;
}

export const WelcomeBack: React.FC<WelcomeBackProps> = ({
  name,
  cartRestaurantName,
  cartItemCount = 0,
  cartTotalTzs = 0,
  onContinue,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fade, {
      toValue: 1,
      duration: reducedMotion ? 120 : 240,
      useNativeDriver: true,
    }).start();

    const timer = setTimeout(() => {
      onContinue();
    }, 1200);
    return () => clearTimeout(timer);
  }, [fade, reducedMotion, onContinue]);

  const trimmed = name.trim();
  const initials = trimmed
    ? trimmed
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('')
    : 'M';

  return (
    <Animated.View style={[styles.card, { opacity: fade }]}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials}</Text>
      </View>
      <Text style={styles.greeting}>{t('authBackGreeting').replace('{name}', trimmed || 'rafiki')}</Text>
      <Text style={styles.sub}>{t('authBackTakingToCart')}</Text>

      {cartItemCount > 0 && cartRestaurantName ? (
        <View style={styles.cartPill}>
          <Text style={styles.cartText}>
            {`${cartRestaurantName} · ${formatItemCount(cartItemCount, language)} · ${formatMoney(cartTotalTzs)}`}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    card: {
      width: '100%',
      backgroundColor: colors.card,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.xl,
      alignItems: 'center',
    },
    avatar: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.md,
    },
    avatarText: { ...Typography.heading2, color: colors.primary },
    greeting: { ...Typography.heading2, color: colors.textPrimary, textAlign: 'center' },
    sub: { ...Typography.bodySmall, color: colors.textSecondary, textAlign: 'center', marginTop: 4 },
    cartPill: {
      marginTop: Spacing.md,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.pill,
    },
    cartText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
  });
