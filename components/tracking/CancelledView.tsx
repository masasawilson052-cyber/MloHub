import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { XCircle } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Order } from '../../types/domain';
import { CustomerOrderRefundTimeline } from '../../types/moneyControl';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../ui/Button';
import { RefundTimelineCard } from '../orders/RefundTimelineCard';

export interface CancelledViewProps {
  order: Order;
  refundTimeline: CustomerOrderRefundTimeline | null;
  onOpenHelp: () => void;
}

export const CancelledView: React.FC<CancelledViewProps> = ({
  order,
  refundTimeline,
  onOpenHelp,
}) => {
  const router = useRouter();
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const restaurant = order.restaurantName || 'Restaurant';
  const source = (order.cancellationSource || '').toUpperCase();
  const whoText =
    source === 'CUSTOMER'
      ? t('trackingCancelledByYou')
      : source === 'SYSTEM' || order.cancellationReasonCode === 'ACCEPT_TIMEOUT'
      ? t('trackingCancelledAuto')
      : t('trackingCancelledByRestaurant').replace('{restaurant}', restaurant);

  const wasPaidOnline =
    order.paymentStatus === 'SUCCESS' ||
    order.paymentStatus === 'REFUNDED' ||
    Boolean(refundTimeline);

  const handleFindSimilar = () => {
    const query = order.restaurantCuisine || '';
    if (query) {
      router.push(`/(tabs)/explore?q=${encodeURIComponent(query)}` as any);
    } else {
      router.push('/(tabs)/explore' as any);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.hero}>
        <View style={styles.iconCircle}>
          <XCircle size={38} color={colors.error} />
        </View>
        <Text style={styles.title}>{t('trackingHeadlineCancelled')}</Text>
        <Text style={styles.whoText}>{whoText}</Text>
        {order.cancellationReason ? (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonText}>{order.cancellationReason}</Text>
          </View>
        ) : null}
        <Text style={styles.sorry}>{t('trackingSorryAboutThat')}</Text>
      </View>

      {wasPaidOnline ? (
        <RefundTimelineCard
          refund={refundTimeline}
          fallbackAmountTzs={order.totalTzs || 0}
          language={language}
        />
      ) : (
        <View style={styles.noChargeCard}>
          <Text style={styles.noChargeText}>{t('trackingNothingCharged')}</Text>
        </View>
      )}

      <Button
        title={t('trackingFindSimilar')}
        onPress={handleFindSimilar}
        fullWidth
      />

      <TouchableOpacity
        style={styles.helpLink}
        onPress={onOpenHelp}
        accessibilityRole="button"
      >
        <Text style={styles.helpLinkText}>{t('trackingRefundHelp')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.md,
    },
    hero: {
      alignItems: 'center',
      paddingVertical: Spacing.sm,
      gap: Spacing.xs,
    },
    iconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    whoText: {
      ...Typography.body,
      fontWeight: '600',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    reasonBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
    },
    reasonText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    sorry: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    noChargeCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      alignItems: 'center',
    },
    noChargeText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    helpLink: {
      alignSelf: 'center',
      paddingVertical: Spacing.xs,
    },
    helpLinkText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
