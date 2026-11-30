import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Order } from '../../types/domain';
import { FeeBreakdown } from '../checkout/FeeBreakdown';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatTzs } from '../../utils/formatters';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export interface OrderReceiptProps {
  order: Order;
}

export const OrderReceipt: React.FC<OrderReceiptProps> = ({ order }) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const styles = createStyles(colors);

  const items = order.items || [];
  const isDelivery = (order.fulfillmentType || 'Delivery') === 'Delivery';

  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        {language === 'sw' ? 'Muhtasari wa Malipo' : 'Receipt & Payment'}
      </Text>

      {/* Items list */}
      <View style={styles.itemsList}>
        {items.map((item, index) => {
          const name = item.itemNameSnapshot || 'Item';
          const qty = item.quantity || 1;
          const price = item.priceSnapshot || item.priceTzsSnapshot || 0;
          const lineTotal = price * qty;

          return (
            <View key={item.id || String(index)} style={styles.itemRow}>
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {qty}x {name}
                </Text>
              </View>
              <Text style={styles.itemPrice}>{formatTzs(lineTotal)}</Text>
            </View>
          );
        })}
      </View>

      <View style={styles.divider} />

      {/* Standard FeeBreakdown component */}
      <FeeBreakdown
        foodSubtotalTzs={order.subtotalTzs}
        deliveryFeeTzs={order.deliveryFeeTzs}
        serviceFeeTzs={order.serviceFeeTzs}
        totalTzs={order.totalTzs}
        fulfillmentType={order.fulfillmentType || 'Delivery'}
        hideDeliveryFee={!isDelivery}
        compact={true}
      />

      <View style={styles.paymentInfoRow}>
        <Text style={styles.paymentLabel}>
          {language === 'sw' ? 'Hali ya Malipo:' : 'Payment Status:'}
        </Text>
        <View
          style={[
            styles.paymentBadge,
            order.paymentStatus === 'SUCCESS' ? styles.badgePaid : styles.badgePending,
          ]}
        >
          <Text
            style={[
              order.paymentStatus === 'SUCCESS'
                ? styles.badgePaidText
                : styles.badgePendingText,
            ]}
          >
            {order.paymentStatus}
          </Text>
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      marginTop: Spacing.md,
    },
    title: {
      ...Typography.H3,
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: Spacing.sm,
    },
    itemsList: {
      gap: Spacing.xs,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    itemInfo: {
      flex: 1,
      marginRight: Spacing.sm,
    },
    itemName: {
      ...Typography.Body,
      fontSize: 13,
      color: colors.textPrimary,
    },
    itemPrice: {
      ...Typography.Body,
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    divider: {
      height: 1,
      backgroundColor: colors.divider,
      marginVertical: Spacing.sm,
    },
    paymentInfoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: Spacing.sm,
      paddingTop: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    paymentLabel: {
      ...Typography.Caption,
      fontSize: 12,
      color: colors.textSecondary,
    },
    paymentBadge: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: Radii.sm,
    },
    badgePaid: {
      backgroundColor: colors.success + '15',
    },
    badgePaidText: {
      ...Typography.Caption,
      fontSize: 11,
      fontWeight: '700',
      color: colors.success,
    },
    badgePending: {
      backgroundColor: colors.warning + '15',
    },
    badgePendingText: {
      ...Typography.Caption,
      fontSize: 11,
      fontWeight: '700',
      color: colors.warning,
    },
  });
