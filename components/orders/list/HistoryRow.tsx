import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Order } from '../../../types/domain';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../utils/format';
import { computeItemsSummary } from '../../tracking/trackingState';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { HistoryActionKind, resolveHistoryActions } from './historyActions';

export interface HistoryRowProps {
  order: Order;
  ratedStars?: number;
  isDesktop?: boolean;
  onPressRow: (_order: Order) => void;
  onAction: (_action: HistoryActionKind, _order: Order) => void;
}

function formatDayMonth(iso: string | undefined, t: (_k: string) => string): string {
  const dt = iso ? new Date(iso) : new Date();
  if (!Number.isFinite(dt.getTime())) return '';
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Dar_es_Salaam',
    day: 'numeric',
    month: 'numeric',
  });
  const parts = fmt.formatToParts(dt);
  const d = parts.find((p) => p.type === 'day')?.value || '1';
  const mIdx = Math.max(0, Math.min(11, parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10) - 1));
  return `${d} ${t(`orderShortMonth${mIdx}`)}`;
}

export const HistoryRow: React.FC<HistoryRowProps> = ({
  order,
  ratedStars,
  isDesktop = false,
  onPressRow,
  onAction,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const isCancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const isPickup = order.fulfillmentType !== 'Delivery';
  const statusKey = isCancelled
    ? 'ordersHistoryStatusCancelled'
    : isPickup
    ? 'ordersHistoryStatusPickedUp'
    : 'ordersHistoryStatusDelivered';

  const dateText = formatDayMonth(order.completedAt || order.cancelledAt || order.createdAt, t);
  const amountText = formatTzs(order.totalTzs || 0);
  const itemsLine = computeItemsSummary(order);

  const metaLine = isCancelled && (order.paymentStatus === 'SUCCESS' || order.paymentStatus === 'REFUNDED')
    ? t('ordersHistoryMetaRefunded')
        .replace('{date}', dateText)
        .replace('{amount}', amountText)
        .replace('{method}', order.paymentMethod || 'Mobile Money')
    : ratedStars
    ? t('ordersHistoryMetaRated')
        .replace('{date}', dateText)
        .replace('{amount}', amountText)
        .replace('{stars}', String(ratedStars))
    : t('ordersHistoryMetaBase')
        .replace('{date}', dateText)
        .replace('{amount}', amountText);

  const actions = resolveHistoryActions(order, { isRated: Boolean(ratedStars) });

  const actionLabel = (kind: HistoryActionKind): string => {
    if (kind === 'REORDER') return t('ordersActionReorder');
    if (kind === 'RECEIPT') return t('ordersActionReceipt');
    if (kind === 'RATE_IT') return t('ordersActionRateIt');
    if (kind === 'ORDER_AGAIN') return t('ordersActionOrderAgain');
    return t('ordersActionSeeRefund');
  };

  const actionButtons = (
    <View style={styles.actionsRow}>
      {actions.map((act) => (
        <TouchableOpacity
          key={act}
          style={styles.actionBtn}
          onPress={() => onAction(act, order)}
          accessibilityRole="button"
        >
          <Text style={styles.actionBtnText}>{actionLabel(act)}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <TouchableOpacity
      style={[styles.card, isDesktop && styles.cardDesktop]}
      onPress={() => onPressRow(order)}
      accessibilityRole="button"
    >
      <View style={styles.mainCol}>
        <View style={styles.topRow}>
          <Text style={styles.restaurant} numberOfLines={1}>
            {order.restaurantName || 'Restaurant'}
          </Text>
          <View style={[styles.pill, isCancelled ? styles.pillCancelled : styles.pillDone]}>
            <Text style={[styles.pillText, { color: isCancelled ? colors.error : colors.success }]}>
              {t(statusKey)}
            </Text>
          </View>
        </View>

        {itemsLine ? (
          <Text style={styles.itemsLine} numberOfLines={1}>
            {itemsLine}
          </Text>
        ) : null}

        <Text style={styles.metaLine} numberOfLines={1}>
          {metaLine}
        </Text>

        {!isDesktop ? actionButtons : null}
      </View>

      {isDesktop ? actionButtons : null}
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    cardDesktop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
    },
    mainCol: {
      flex: 1,
      gap: 4,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    restaurant: {
      ...Typography.bodyLarge,
      fontWeight: '800',
      color: colors.textPrimary,
      flex: 1,
    },
    pill: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 2,
      borderRadius: Radii.pill,
    },
    pillDone: {
      backgroundColor: colors.successSoft,
    },
    pillCancelled: {
      backgroundColor: colors.surfaceMuted,
    },
    pillText: {
      ...Typography.labelSmall,
      fontWeight: '700',
    },
    itemsLine: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    metaLine: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: Spacing.xs,
      marginTop: Spacing.xs,
    },
    actionBtn: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    actionBtnText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
    },
  });
