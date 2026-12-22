import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Store } from 'lucide-react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatTzs } from '../../utils/format';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { computeItemsSummary } from './trackingState';

export interface TrackingOrderCardProps {
  order: Order;
  ratedStars?: number | null;
  onPressDetails: () => void;
}

export const TrackingOrderCard: React.FC<TrackingOrderCardProps> = ({
  order,
  ratedStars,
  onPressDetails,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const itemsText = computeItemsSummary(order);
  const amountText = formatTzs(order.totalTzs || 0);
  const summaryKey =
    order.paymentStatus === 'SUCCESS' ? 'trackingPaidSummary' : 'trackingCashSummary';
  const summaryText = t(summaryKey)
    .replace('{items}', itemsText || `#${order.orderNumber}`)
    .replace('{amount}', amountText);

  return (
    <View style={styles.card}>
      {order.restaurantLogoUrl ? (
        <Image source={{ uri: order.restaurantLogoUrl }} style={styles.logo} />
      ) : (
        <View style={styles.logoFallback}>
          <Store size={20} color={colors.primary} />
        </View>
      )}

      <View style={styles.body}>
        <View style={styles.topRow}>
          <Text style={styles.name} numberOfLines={1}>
            {order.restaurantName || 'Restaurant'}
          </Text>
          {ratedStars ? (
            <View style={styles.ratedBadge}>
              <Text style={styles.ratedText}>
                {t('trackingYouRated').replace('{stars}', String(ratedStars))}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.summary} numberOfLines={2}>
          {summaryText}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.detailsBtn}
        onPress={onPressDetails}
        accessibilityRole="button"
      >
        <Text style={styles.detailsText}>{t('trackingDetailsBtn')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    logo: {
      width: 44,
      height: 44,
      borderRadius: Radii.md,
    },
    logoFallback: {
      width: 44,
      height: 44,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      gap: 2,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    name: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    ratedBadge: {
      backgroundColor: colors.successSoft,
      borderRadius: 999,
      paddingHorizontal: Spacing.xs,
      paddingVertical: 2,
    },
    ratedText: {
      ...Typography.labelSmall,
      fontWeight: '700',
      color: colors.success,
    },
    summary: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    detailsBtn: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    detailsText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
    },
  });
