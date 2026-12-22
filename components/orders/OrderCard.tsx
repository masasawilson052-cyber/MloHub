import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatTzs } from '../../utils/formatters';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

export interface OrderCardProps {
  order: Order;
  onPress: () => void;
  onReorder?: () => void;
  onRate?: () => void;
  onPayNow?: () => void;
}

export const OrderCard: React.FC<OrderCardProps> = ({
  order,
  onPress,
  onReorder,
  onRate,
  onPayNow,
}) => {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const isDelivery = (order.fulfillmentType || 'Delivery') === 'Delivery';
  const targetIso = order.promisedAt || order.estimatedReadyAt;
  const timeFormatted = formatDarTime(targetIso);
  const createdTime = formatDarTime(order.createdAt);

  const isActive =
    order.status === 'PENDING' ||
    order.status === 'ACCEPTED' ||
    order.status === 'PREPARING' ||
    order.status === 'READY' ||
    order.status === 'OUT_FOR_DELIVERY';

  const isTerminalFailure = order.status === 'CANCELLED' || order.status === 'REJECTED';

  const getStatusLabel = () => {
    switch (order.status) {
      case 'PENDING':
        return translate("customer.order.received", language);
      case 'ACCEPTED':
        return translate("customer.quote.accepted", language);
      case 'PREPARING':
        return translate("customer.order.cooking", language);
      case 'READY':
        return isDelivery
          ? translate("customer.order.readyForDriver", language)
          : translate("customer.order.readyForPickup", language);
      case 'OUT_FOR_DELIVERY':
        return translate("customer.order.onTheWay", language);
      case 'COMPLETED':
        return translate("customer.booking.completed", language);
      case 'REJECTED':
        return translate("customer.order.rejected", language);
      case 'CANCELLED':
        return translate("customer.payments.cancelled", language);
      default:
        return order.status;
    }
  };

  const getStatusStyle = () => {
    if (order.status === 'COMPLETED') return styles.statusSuccess;
    if (isTerminalFailure) return styles.statusError;
    return styles.statusPrimary;
  };

  const itemsCount = (order.items || []).reduce((acc, it) => acc + (it.quantity || 1), 0);

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.85}
      accessible={true}
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.orderNumber}`}
    >
      {/* Header: Order Number, Date & Status Badge */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.orderNumber}>#{order.orderNumber}</Text>
          {createdTime ? (
            <Text style={styles.orderTime}>{createdTime}</Text>
          ) : null}
        </View>

        <View style={[styles.statusBadge, getStatusStyle()]}>
          <Text style={styles.statusBadgeText}>{getStatusLabel()}</Text>
        </View>
      </View>

      {/* Restaurant Name & Fulfillment */}
      <View style={styles.midRow}>
        <Text style={styles.restaurantName} numberOfLines={1}>
          {order.restaurantName || 'Restaurant'}
        </Text>
        <View style={styles.fulfillmentBadge}>
          <Icon
            name={resolveIconName(String(isDelivery ? 'bicycle-outline' : 'bag-outline'))}
            size={12}
            color={colors.textSecondary}
          />
          <Text style={styles.fulfillmentText}>{order.fulfillmentType || 'Delivery'}</Text>
        </View>
      </View>

      {/* Arrival Teaser for Active Orders */}
      {isActive && timeFormatted ? (
        <View style={styles.arrivalTeaserRow}>
          <Icon name="clock" size={14} color={colors.primary} />
          <Text style={styles.arrivalTeaserText}>
            {isDelivery ? t('trackingArrivesBy') : t('trackingReadyBy')} {timeFormatted}
          </Text>
        </View>
      ) : null}

      {/* Items summary and Total */}
      <View style={styles.footerRow}>
        <Text style={styles.itemsSummary}>
          {itemsCount} {itemsCount === 1 ? (translate("customer.order.item", language)) : (translate("customer.order.items", language))}
        </Text>
        <Text style={styles.totalPrice}>{formatTzs(order.totalTzs)}</Text>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.trackBtn} onPress={onPress} activeOpacity={0.7}>
          <Text style={styles.trackBtnText}>{t('orderTrackButton')}</Text>
          <Icon name="arrowRight" size={13} color={colors.primary} />
        </TouchableOpacity>

        {order.paymentStatus === 'PENDING' && onPayNow ? (
          <TouchableOpacity style={styles.payBtn} onPress={onPayNow} activeOpacity={0.7}>
            <Text style={styles.payBtnText}>
              {translate("customer.order.payNow", language)}
            </Text>
          </TouchableOpacity>
        ) : null}

        {order.status === 'COMPLETED' && onRate ? (
          <TouchableOpacity style={styles.reorderBtn} onPress={onRate} activeOpacity={0.7}>
            <Icon name="starOutline" size={14} color={colors.warning} />
            <Text style={styles.reorderBtnText}>
              {translate("customer.order.rate", language)}
            </Text>
          </TouchableOpacity>
        ) : null}

        {order.status === 'COMPLETED' && onReorder ? (
          <TouchableOpacity style={styles.reorderBtn} onPress={onReorder} activeOpacity={0.7}>
            <Icon name="refresh" size={14} color={colors.textSecondary} />
            <Text style={styles.reorderBtnText}>
              {translate("customer.order.orderAgain", language)}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      marginBottom: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Spacing.xs,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    orderNumber: {
      ...Typography.H3,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    orderTime: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: Radii.sm,
    },
    statusPrimary: {
      backgroundColor: colors.primary + '15',
    },
    statusSuccess: {
      backgroundColor: colors.success + '15',
    },
    statusError: {
      backgroundColor: colors.error + '15',
    },
    statusBadgeText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    midRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 2,
    },
    restaurantName: {
      ...Typography.Body,
      fontSize: Typography.body.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
      flex: 1,
      marginRight: Spacing.sm,
    },
    fulfillmentBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.surfaceInteractive,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: Radii.xs,
    },
    fulfillmentText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
    },
    arrivalTeaserRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primary + '10',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.sm,
      marginTop: Spacing.sm,
    },
    arrivalTeaserText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
    },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: Spacing.sm,
      paddingTop: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    itemsSummary: {
      ...Typography.Caption,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
    },
    totalPrice: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.sm,
      paddingTop: Spacing.xs,
    },
    trackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: Radii.sm,
      backgroundColor: colors.primary + '12',
    },
    trackBtnText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
    },
    payBtn: {
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: Radii.sm,
      backgroundColor: colors.warning,
    },
    payBtnText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.white,
    },
    reorderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceInteractive,
    },
    reorderBtnText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
  });
