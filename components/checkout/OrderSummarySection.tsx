import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { CartItem } from '../../services/cart/cartCore';
import { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { resolvePreviewDiscountTitle } from '../../utils/checkoutPriceGuard';

export interface OrderSummarySectionProps {
  items: CartItem[];
  preview: ServerOrderPricingPreview | null;
  areaLabel?: string | null;
  isPickup: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onEditInCart: () => void;
  stepNumber?: number;
  restaurantName?: string | null;
}

export const OrderSummarySection: React.FC<OrderSummarySectionProps> = ({
  items,
  preview,
  areaLabel,
  isPickup,
  expanded,
  onToggleExpand,
  onEditInCart,
  stepNumber,
  restaurantName,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const totalQty = items.reduce((acc, i) => acc + i.quantity, 0);
  const totalTzs = preview?.totalTzs ?? items.reduce((acc, i) => acc + i.priceTzs * i.quantity, 0);
  const discountTitle = resolvePreviewDiscountTitle(preview, language);
  const titleText = stepNumber ? `${stepNumber}. ${t('checkoutYourOrderTitle')}` : t('checkoutYourOrderTitle');

  if (!expanded) {
    const collapsedLine = t('checkoutOrderSummaryCollapsed')
      .replace('{count}', formatItemCount(totalQty, language))
      .replace('{total}', formatMoney(totalTzs));
    return (
      <TouchableOpacity style={styles.card} onPress={onToggleExpand} accessibilityRole="button">
        <View style={styles.headerRow}>
          <Text style={styles.title}>{titleText}</Text>
          <Text style={styles.actionText}>{t('checkoutEditAction')}</Text>
        </View>
        <Text style={styles.collapsedText}>{collapsedLine}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>{titleText}</Text>
          {restaurantName ? <Text style={styles.restSub}>{restaurantName}</Text> : null}
        </View>
        <TouchableOpacity onPress={onEditInCart} accessibilityRole="button">
          <Text style={styles.actionText}>{t('checkoutEditInCart')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.itemsList}>
        {items.map((it) => {
          const name = language === 'sw' && it.dishNameSwahili ? it.dishNameSwahili : it.dishName;
          return (
            <View key={it.cartLineId || it.dishId} style={styles.itemRow}>
              <Text style={styles.itemName} numberOfLines={1}>
                {it.quantity}× {name}
              </Text>
              <Text style={styles.itemPrice}>{formatMoney(it.priceTzs * it.quantity)}</Text>
            </View>
          );
        })}
      </View>

      {preview ? (
        <View style={styles.bill}>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>{t('checkoutFoodLabel')}</Text>
            <Text style={styles.billVal}>{formatMoney(preview.subtotalTzs)}</Text>
          </View>
          {!isPickup ? (
            <View style={styles.billRow}>
              <Text style={styles.billLabel}>
                {t('checkoutDeliveryToArea').replace('{area}', areaLabel || 'Tanzania')}
              </Text>
              <Text style={styles.billVal}>{formatMoney(preview.deliveryFeeTzs)}</Text>
            </View>
          ) : null}
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>{t('checkoutServiceFee')}</Text>
            <Text style={styles.billVal}>{formatMoney(preview.serviceFeeTzs)}</Text>
          </View>
          {preview.discountTzs > 0 ? (
            <View style={styles.billRow}>
              <Text style={styles.discountLabel}>{discountTitle || t('cartBillDiscount')}</Text>
              <Text style={styles.discountVal}>- {formatMoney(preview.discountTzs)}</Text>
            </View>
          ) : null}
          <View style={styles.divider} />
          <View style={styles.billRow}>
            <Text style={styles.totalLabel}>{t('checkoutTotalLabel')}</Text>
            <Text style={styles.totalVal}>{formatMoney(preview.totalTzs)}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      marginBottom: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    title: { ...Typography.heading3, color: colors.textPrimary },
    restSub: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
    actionText: { ...Typography.labelLarge, color: colors.primary },
    collapsedText: { ...Typography.bodySmall, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
    itemsList: { marginTop: Spacing.xs, gap: 6 },
    itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    itemName: { ...Typography.bodySmall, color: colors.textPrimary, flex: 1 },
    itemPrice: { ...Typography.bodySmall, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
    bill: { marginTop: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, gap: 6 },
    billRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    billLabel: { ...Typography.bodySmall, color: colors.textSecondary },
    billVal: { ...Typography.bodySmall, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    discountLabel: { ...Typography.bodySmall, color: colors.success, fontWeight: '700' },
    discountVal: { ...Typography.bodySmall, color: colors.success, fontWeight: '700', fontVariant: ['tabular-nums'] },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginVertical: 4 },
    totalLabel: { ...Typography.heading3, color: colors.textPrimary },
    totalVal: { ...Typography.heading3, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  });
