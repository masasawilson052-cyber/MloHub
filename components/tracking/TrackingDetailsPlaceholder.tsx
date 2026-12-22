import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatTzs } from '../../utils/format';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export interface TrackingDetailsPlaceholderProps {
  order: Order;
}

export const TrackingDetailsPlaceholder: React.FC<TrackingDetailsPlaceholderProps> = ({
  order,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const items = order.items || [];

  return (
    <View style={styles.wrap}>
      <Text style={styles.heading}>{t('trackingFinishedTitle')}</Text>

      <View style={styles.card}>
        <Text style={styles.restaurant}>{order.restaurantName || 'Restaurant'}</Text>
        <Text style={styles.meta}>
          {`${order.orderNumber} · ${formatDarTime(order.createdAt) || ''}`}
        </Text>

        <View style={styles.divider} />

        {items.map((item) => (
          <View key={item.id} style={styles.itemRow}>
            <Text style={styles.itemName}>
              {`${item.quantity}× ${item.itemNameSnapshot}`}
            </Text>
            <Text style={styles.itemPrice}>{formatTzs(item.subtotal || 0)}</Text>
          </View>
        ))}

        <View style={styles.divider} />

        <View style={styles.itemRow}>
          <Text style={styles.totalLabel}>{t('feeBreakdownTotal')}</Text>
          <Text style={styles.totalValue}>{formatTzs(order.totalTzs || 0)}</Text>
        </View>
      </View>

      <View style={styles.noteBox}>
        <Text style={styles.noteText}>{t('trackingReceiptPendingNote')}</Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.md,
    },
    heading: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    restaurant: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    meta: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: Spacing.xs,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    itemName: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      flex: 1,
    },
    itemPrice: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    totalLabel: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    totalValue: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.primary,
      fontVariant: ['tabular-nums'],
    },
    noteBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
    },
    noteText: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
  });
