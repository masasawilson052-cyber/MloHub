import { Typography } from '../../theme/typography';
import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { useLanguage } from '../../context/LanguageContext';
import { FeeBreakdown } from '../checkout/FeeBreakdown';

export interface PaymentSummaryCardProps {
  colors: ThemeColors;
  restaurantName: string;
  isReservation: boolean;
  isCustomMeal: boolean;
  subtotal: number;
  currentDelivery: number;
  currentServiceFee: number;
  totalBill: number;
}

export const PaymentSummaryCard: React.FC<PaymentSummaryCardProps> = ({
  colors,
  restaurantName,
  isReservation,
  isCustomMeal,
  subtotal,
  currentDelivery,
  currentServiceFee,
  totalBill,
}) => {
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTop}>
        <Text style={styles.restaurantName}> {restaurantName}</Text>
        <View style={styles.badgePill}>
          <Text style={styles.badgePillText}>
            {isReservation ? '🪑 Reservation' : isCustomMeal ? '🍲 Custom' : '🍲 Order'}
          </Text>
        </View>
      </View>

      <FeeBreakdown
        foodSubtotalTzs={subtotal}
        deliveryFeeTzs={isReservation ? 0 : currentDelivery}
        serviceFeeTzs={isReservation ? 0 : currentServiceFee}
        totalTzs={totalBill}
        fulfillmentType={isReservation ? 'Reservation' : 'Delivery'}
        hideDeliveryFee={isReservation}
        compact={true}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    summaryCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.xl,
      padding: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    summaryTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    restaurantName: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.text,
      flex: 1,
    },
    badgePill: {
      backgroundColor: colors.surfaceHover,
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: Radii.full,
    },
    badgePillText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: 10,
    },
    priceRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 4,
    },
    priceLabel: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
    },
    priceVal: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.text,
    },
    totalRow: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 8,
      marginTop: 4,
    },
    totalLabel: {
      fontSize: Typography.body.fontSize,
      fontWeight: '900',
      color: colors.text,
    },
    totalVal: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '900',
      color: colors.primary,
    },
  });
