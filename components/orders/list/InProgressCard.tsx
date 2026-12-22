import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Order } from '../../../types/domain';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { formatArrivalWindow } from '../../../utils/arrivalWindow';
import { formatDarTime } from '../../../utils/openingStatus';
import { formatTzs } from '../../../utils/format';
import { computeItemsSummary } from '../../tracking/trackingState';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export interface InProgressCardProps {
  order: Order;
  onTrack: (_order: Order) => void;
  onPayNow: (_order: Order) => void;
}

function stagePillKey(status: string, isPickup: boolean): string {
  if (status === 'OUT_FOR_DELIVERY') return 'ordersStageOnTheWay';
  if (status === 'READY' && isPickup) return 'ordersStageReadyPickup';
  if (status === 'PREPARING' || status === 'ACCEPTED' || status === 'READY') {
    return 'ordersStageCookingNow';
  }
  return 'ordersStageWaitingAccept';
}

export const InProgressCard: React.FC<InProgressCardProps> = ({
  order,
  onTrack,
  onPayNow,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const isPickup = order.fulfillmentType !== 'Delivery';
  const isUnpaidOnline =
    order.paymentMethod !== 'CASH' &&
    order.paymentStatus !== 'SUCCESS' &&
    order.paymentStatus !== 'PENDING_CASH';

  const windowText =
    (order.etaWindowFrom && order.etaWindowTo
      ? formatArrivalWindow(order.etaWindowFrom, order.etaWindowTo)
      : null) ||
    formatDarTime(order.promisedAt || order.estimatedReadyAt) ||
    '';

  const windowLine = windowText
    ? t(isPickup ? 'ordersReadyWindow' : 'ordersArrivesWindow').replace('{window}', windowText)
    : '';

  const itemsLine = computeItemsSummary(order);

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={isUnpaidOnline ? styles.unpaidPill : styles.stagePill}>
          <Text style={isUnpaidOnline ? styles.unpaidPillText : styles.stagePillText}>
            {isUnpaidOnline
              ? t('ordersPaymentNotFinished')
              : t(stagePillKey(order.status, isPickup))}
          </Text>
        </View>
        {windowLine ? <Text style={styles.windowText}>{windowLine}</Text> : null}
      </View>

      <Text style={styles.restaurant} numberOfLines={1}>
        {order.restaurantName || 'Restaurant'}
      </Text>

      {itemsLine ? (
        <Text style={styles.itemsLine} numberOfLines={1}>
          {itemsLine}
        </Text>
      ) : null}

      <View style={styles.footerRow}>
        <Text style={styles.orderNum}>#{order.orderNumber}</Text>
        {isUnpaidOnline ? (
          <TouchableOpacity
            style={styles.payBtn}
            onPress={() => onPayNow(order)}
            accessibilityRole="button"
          >
            <Text style={styles.trackBtnText}>
              {t('ordersPayAmountBtn').replace('{amount}', formatTzs(order.totalTzs || 0))}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.trackBtn}
            onPress={() => onTrack(order)}
            accessibilityRole="button"
          >
            <Text style={styles.trackBtnText}>{t('ordersTrackBtn')}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderWidth: 1.5,
      borderColor: colors.primary,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.xs,
    },
    stagePill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 3,
      borderRadius: Radii.pill,
    },
    stagePillText: {
      ...Typography.labelSmall,
      fontWeight: '800',
      color: colors.primary,
    },
    unpaidPill: {
      backgroundColor: colors.warningSoft,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 3,
      borderRadius: Radii.pill,
    },
    unpaidPillText: {
      ...Typography.labelSmall,
      fontWeight: '800',
      color: colors.warning,
    },
    windowText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    restaurant: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    itemsLine: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.xs,
    },
    orderNum: {
      ...Typography.caption,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    trackBtn: {
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.pill,
    },
    payBtn: {
      backgroundColor: colors.warning,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.pill,
    },
    trackBtnText: {
      ...Typography.bodySmall,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
