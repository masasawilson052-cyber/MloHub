import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../../context/CartContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { FeeBreakdown } from '../checkout/FeeBreakdown';
import { Button } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { translate } from '../../i18n/translate';

export interface RestaurantDesktopCartPanelProps {
  deliveryFeeFromTzs?: number | null;
  onReviewOrder: () => void;
}

export const RestaurantDesktopCartPanel: React.FC<RestaurantDesktopCartPanelProps> = ({
  deliveryFeeFromTzs,
  onReviewOrder,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t, language } = useLanguage();
  const { items, totalItems, subtotalTzs, serviceFeeTzs, updateQuantity } = useCart();

  const estimatedTotal = subtotalTzs + serviceFeeTzs + (deliveryFeeFromTzs ?? 0);

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>{translate('common.cartPanel.yourOrder', language)}</Text>
        {totalItems > 0 ? (
          <Text style={styles.countBadge}>{formatItemCount(totalItems, language)}</Text>
        ) : null}
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="bag-handle-outline" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>
            {translate('common.cartPanel.emptyHint', language)}
          </Text>
        </View>
      ) : (
        <>
          <ScrollView style={styles.itemsList} showsVerticalScrollIndicator={false}>
            {items.map((item) => {
              const lineId = item.cartLineId || item.dishId;
              return (
                <View key={lineId} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName} numberOfLines={2}>
                      {item.dishName}
                    </Text>
                    <Text style={styles.itemPrice}>
                      {formatMoney(item.priceTzs * item.quantity)}
                    </Text>
                  </View>
                  <View style={styles.qtyWrap}>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => updateQuantity(lineId, item.quantity - 1)}
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease quantity of ${item.dishName}`}
                    >
                      <Ionicons
                        name={item.quantity === 1 ? 'trash-outline' : 'remove'}
                        size={14}
                        color={item.quantity === 1 ? colors.error : colors.primary}
                      />
                    </TouchableOpacity>
                    <Text style={styles.qtyText}>{item.quantity}</Text>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => updateQuantity(lineId, item.quantity + 1)}
                      accessibilityRole="button"
                      accessibilityLabel={`Increase quantity of ${item.dishName}`}
                    >
                      <Ionicons name="add" size={14} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <FeeBreakdown
            foodSubtotalTzs={subtotalTzs}
            deliveryFeePending={true}
            deliveryFromFeeTzs={deliveryFeeFromTzs}
            serviceFeeTzs={serviceFeeTzs}
            totalTzs={estimatedTotal}
            fulfillmentType="Delivery"
            compact={true}
            containerStyle={styles.fees}
          />

          <Button
            title={`${t('cartProceedReview')} (${formatItemCount(totalItems, language)})`}
            onPress={onReviewOrder}
            variant="primary"
            size="md"
            fullWidth={true}
          />
        </>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    panel: {
      width: 340,
      backgroundColor: colors.card,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      alignSelf: 'flex-start',
      marginTop: Spacing.md,
      marginRight: Spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    title: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    countBadge: {
      ...Typography.caption,
      color: colors.primary,
      fontWeight: '700',
    },
    emptyWrap: {
      alignItems: 'center',
      paddingVertical: Spacing.xl,
      gap: Spacing.sm,
    },
    emptyText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    itemsList: {
      maxHeight: 280,
      marginBottom: Spacing.md,
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
      gap: Spacing.sm,
    },
    itemInfo: {
      flex: 1,
    },
    itemName: {
      ...Typography.label,
      color: colors.textPrimary,
    },
    itemPrice: {
      ...Typography.caption,
      color: colors.primary,
      marginTop: Spacing.xxs,
    },
    qtyWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    qtyBtn: {
      width: 32,
      height: 32,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qtyText: {
      ...Typography.label,
      color: colors.textPrimary,
      minWidth: 18,
      textAlign: 'center',
    },
    fees: {
      marginBottom: Spacing.md,
    },
  });
