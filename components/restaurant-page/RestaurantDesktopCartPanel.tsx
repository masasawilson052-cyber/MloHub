import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { useCart } from '../../context/CartContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { OrderRepository } from '../../repositories/orders.repository';
import { FeeBreakdown } from '../checkout/FeeBreakdown';
import { Button, Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { isOrderPricingError } from '../../utils/checkoutPriceGuard';
import { formatMoney } from '../../utils/format';
import { formatArrivalWindow } from '../../utils/arrivalWindow';
import { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';

export interface RestaurantDesktopCartPanelProps {
  deliveryFeeFromTzs?: number | null;
  branchId?: string;
  service?: 'DELIVERY' | 'PICKUP';
  onReviewOrder: () => void;
}

export const RestaurantDesktopCartPanel: React.FC<RestaurantDesktopCartPanelProps> = ({
  deliveryFeeFromTzs,
  branchId,
  service = 'DELIVERY',
  onReviewOrder,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t, language } = useLanguage();
  const { items, totalItems, subtotalTzs, serviceFeeTzs, updateQuantity } = useCart();
  const [preview, setPreview] = useState<ServerOrderPricingPreview | null>(null);

  useEffect(() => {
    const activeBranchId = branchId || items[0]?.branchId;
    if (!activeBranchId || items.length === 0) {
      setPreview(null);
      return;
    }
    let active = true;
    OrderRepository.previewOrderPricing({
      branchId: activeBranchId,
      items: items.map((i) => ({ menuItemId: i.dishId, quantity: i.quantity, selectedModifiers: i.selectedModifiers })),
      fulfillmentType: service === 'PICKUP' ? 'Takeaway' : 'Delivery',
    })
      .then((res) => {
        if (active) setPreview(res && !isOrderPricingError(res) ? res : null);
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, [branchId, items, service]);

  const lang = language === 'sw' ? 'sw' : 'en';
  const arrivalStr = preview ? formatArrivalWindow(preview.arriveFrom, preview.arriveTo, lang) : null;
  const estimatedTotal = preview ? preview.totalTzs : subtotalTzs + serviceFeeTzs + (deliveryFeeFromTzs ?? 0);

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('commonOrder')}</Text>
        {totalItems > 0 ? <Text style={styles.countBadge}>{formatItemCount(totalItems, language)}</Text> : null}
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="takeaway" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>{t('restPageEmptyOrder')}</Text>
        </View>
      ) : (
        <>
          <ScrollView style={styles.itemsList} showsVerticalScrollIndicator={false}>
            {items.map((item) => {
              const lineId = item.cartLineId || item.dishId;
              return (
                <View key={lineId} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName} numberOfLines={2}>{item.dishName}</Text>
                    <Text style={styles.itemPrice}>{formatMoney(item.priceTzs * item.quantity)}</Text>
                  </View>
                  <View style={styles.qtyWrap}>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => updateQuantity(lineId, item.quantity - 1)}
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease quantity of ${item.dishName}`}
                    >
                      <Icon name="remove" size={14} color={colors.primary} />
                    </TouchableOpacity>
                    <Text style={styles.qtyText}>{item.quantity}</Text>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => updateQuantity(lineId, item.quantity + 1)}
                      accessibilityRole="button"
                      accessibilityLabel={`Increase quantity of ${item.dishName}`}
                    >
                      <Icon name="add" size={14} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <FeeBreakdown
            foodSubtotalTzs={preview?.subtotalTzs ?? subtotalTzs}
            deliveryFeePending={!preview}
            deliveryFromFeeTzs={preview?.deliveryFeeTzs ?? deliveryFeeFromTzs}
            serviceFeeTzs={preview?.serviceFeeTzs ?? serviceFeeTzs}
            discountTzs={preview?.discountTzs}
            totalTzs={estimatedTotal}
            fulfillmentType={service === 'PICKUP' ? 'Takeaway' : 'Delivery'}
            compact={true}
            containerStyle={styles.fees}
          />

          {arrivalStr ? (
            <Text style={styles.arrivalText}>{t('restPageArrivesWindow', { window: arrivalStr })}</Text>
          ) : null}

          <Button title={t('restPageGoToCheckout')} onPress={onReviewOrder} variant="primary" size="lg" />
        </>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    panel: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { ...Typography.heading3, color: colors.textPrimary, fontWeight: '800' },
    countBadge: { ...Typography.caption, color: colors.textMuted, fontWeight: '700' },
    emptyWrap: { alignItems: 'center', paddingVertical: Spacing.xl, gap: Spacing.sm },
    emptyText: { ...Typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
    itemsList: { maxHeight: 280 },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.xs + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: Spacing.xs,
    },
    itemInfo: { flex: 1, gap: 2 },
    itemName: { ...Typography.bodySmall, color: colors.textPrimary, fontWeight: '700' },
    itemPrice: { ...Typography.caption, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
    qtyWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    qtyBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qtyText: { ...Typography.label, color: colors.textPrimary, fontWeight: '800', fontVariant: ['tabular-nums'] },
    fees: { marginTop: Spacing.xs },
    arrivalText: { ...Typography.caption, color: colors.textSecondary, fontWeight: '700', textAlign: 'center' },
  });
