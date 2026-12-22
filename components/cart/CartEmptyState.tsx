import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Button, Icon } from '../ui';
import { formatMoney } from '../../utils/format';

export interface CartLastOrderSummary {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  itemsSummary: string;
  totalTzs: number;
}

export interface CartEmptyStateProps {
  onFindFood: () => void;
  lastOrder?: CartLastOrderSummary | null;
  onPressOrderAgain?: () => void;
}

export const CartEmptyState: React.FC<CartEmptyStateProps> = ({
  onFindFood,
  lastOrder,
  onPressOrderAgain,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <View style={styles.container}>
      <View style={styles.tile}>
        <Icon name="cart" size={38} color={colors.primary} />
      </View>
      <Text style={styles.title}>{t('cartEmptyTitle')}</Text>
      <Text style={styles.body}>{t('cartEmptyBody')}</Text>
      <Button title={t('cartFindFood')} onPress={onFindFood} variant="primary" />

      {lastOrder && onPressOrderAgain ? (
        <View style={styles.orderAgainCard}>
          <Text style={styles.orderAgainHeading}>{t('cartOrderAgainTitle')}</Text>
          <Text style={styles.orderAgainRest}>{lastOrder.restaurantName}</Text>
          <Text style={styles.orderAgainItems} numberOfLines={2}>
            {lastOrder.itemsSummary} · {formatMoney(lastOrder.totalTzs)}
          </Text>
          <View style={styles.orderAgainBtnWrap}>
            <Button title={t('cartOrderAgainTitle')} onPress={onPressOrderAgain} variant="secondary" fullWidth />
          </View>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.md },
    tile: {
      width: 84,
      height: 84,
      borderRadius: Radii.xl,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.md,
    },
    title: { ...Typography.heading2, color: colors.textPrimary, textAlign: 'center' },
    body: {
      ...Typography.body,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: Spacing.xs,
      marginBottom: Spacing.lg,
      maxWidth: 300,
    },
    orderAgainCard: {
      marginTop: Spacing.xl,
      width: '100%',
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
    },
    orderAgainHeading: { ...Typography.caption, color: colors.primary, fontWeight: '700', textTransform: 'uppercase' },
    orderAgainRest: { ...Typography.heading3, color: colors.textPrimary, marginTop: 4 },
    orderAgainItems: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    orderAgainBtnWrap: { marginTop: Spacing.sm },
  });
