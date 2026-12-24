import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { OrderRepository } from '../../repositories/orders.repository';
import { formatCartOfferProgress, ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { isOrderPricingError } from '../../utils/checkoutPriceGuard';
import { formatMoney } from '../../utils/format';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { BottomSheet, Button, Icon } from '../ui';
import { AppImage } from '../ui/AppImage';

export interface CartPeekSheetProps {
  visible: boolean;
  onClose: () => void;
  onOpenFullCart: () => void;
  onProceedToCheckout: () => void;
}

export const CartPeekSheet: React.FC<CartPeekSheetProps> = ({
  visible,
  onClose,
  onOpenFullCart,
  onProceedToCheckout,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const {
    items,
    restaurantName,
    branchId,
    totalItems,
    subtotalTzs,
    estimatedTotalBillTzs,
    appliedPromoCode,
    selectedFulfillment,
    updateQuantity,
  } = useCart();

  const [preview, setPreview] = useState<ServerOrderPricingPreview | null>(null);
  const effectiveBranchId = branchId || items[0]?.branchId || null;

  useEffect(() => {
    if (!visible || !effectiveBranchId || items.length === 0) {
      setPreview(null);
      return;
    }
    let active = true;
    OrderRepository.previewOrderPricing({
      branchId: effectiveBranchId,
      items: items.map((i) => ({
        menuItemId: i.dishId,
        quantity: i.quantity,
        selectedModifiers: i.selectedModifiers || null,
      })),
      fulfillmentType: selectedFulfillment,
      promotionCode: appliedPromoCode,
    })
      .then((res) => {
        if (!active) return;
        setPreview(res && !isOrderPricingError(res) ? res : null);
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, [visible, effectiveBranchId, items, selectedFulfillment, appliedPromoCode]);

  const lang = language === 'sw' ? 'sw' : 'en';
  const offerBanner = formatCartOfferProgress(preview, lang);
  const displayTotal = preview ? preview.totalTzs : estimatedTotalBillTzs;

  const progressRatio = useMemo(() => {
    if (!offerBanner) return 0;
    if (offerBanner.tone === 'success') return 1;
    const missing = preview?.promotionWarning?.amountMissingTzs ?? 0;
    if (!missing || missing <= 0) return 0;
    const target = subtotalTzs + missing;
    return target > 0 ? Math.min(1, Math.max(0.08, subtotalTzs / target)) : 0;
  }, [offerBanner, preview?.promotionWarning?.amountMissingTzs, subtotalTzs]);

  const titleStr = t('cartPeekTitle', { count: formatItemCount(totalItems, language), total: formatMoney(subtotalTzs) });
  const activeRestaurantName = restaurantName || items[0]?.restaurantName || '';

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      maxHeightRatio={0.55}
    >
      <View style={styles.container}>
        {activeRestaurantName ? (
          <Text style={styles.restName} numberOfLines={1}>{activeRestaurantName}</Text>
        ) : null}
        <Text style={styles.title}>{titleStr}</Text>

        <ScrollView style={styles.itemsList} showsVerticalScrollIndicator={false}>
          {items.map((item) => {
            const name = lang === 'sw' && item.dishNameSwahili ? item.dishNameSwahili : item.dishName;
            const optsText = (item.selectedModifiers || []).map((m) => m.option_name).join(', ');
            const lineKey = item.cartLineId || item.dishId;
            return (
              <View key={lineKey} style={styles.itemRow}>
                <View style={styles.thumbBox}>
                  {item.imageUrl ? (
                    <AppImage source={item.imageUrl} preset="dishCard" fallbackName={name} style={styles.thumbImg} />
                  ) : (
                    <Icon name="food" size={20} color={colors.textMuted} />
                  )}
                </View>
                <View style={styles.itemMid}>
                  <Text style={styles.itemName} numberOfLines={1}>{name}</Text>
                  {optsText ? (
                    <Text style={styles.itemOpts} numberOfLines={1}>{optsText}</Text>
                  ) : null}
                  <Text style={styles.itemPrice}>{formatMoney(item.priceTzs * item.quantity)}</Text>
                </View>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => updateQuantity(lineKey, item.quantity - 1)}
                    accessibilityRole="button"
                    accessibilityLabel={`Decrease ${name}`}
                  >
                    <Icon name="remove" size={14} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.stepQty}>{item.quantity}</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => updateQuantity(lineKey, item.quantity + 1)}
                    accessibilityRole="button"
                    accessibilityLabel={`Increase ${name}`}
                  >
                    <Icon name="add" size={14} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>

        {offerBanner ? (
          <View style={styles.offerBox}>
            <Text style={styles.offerText}>{offerBanner.text}</Text>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
            </View>
          </View>
        ) : null}

        <View style={styles.subtotalRow}>
          <Text style={styles.subtotalLabel}>{t('cartSubtotal')}</Text>
          <Text style={styles.subtotalValue}>{formatMoney(subtotalTzs)}</Text>
        </View>

        <View style={styles.btnRow}>
          <View style={styles.btnHalf}>
            <Button title={t('cartPeekFullCart')} onPress={onOpenFullCart} variant="secondary" fullWidth />
          </View>
          <View style={styles.btnHalf}>
            <Button
              title={t('cartPeekCheckout', { total: formatMoney(displayTotal) })}
              onPress={onProceedToCheckout}
              variant="primary"
              disabled={items.length === 0}
              fullWidth
            />
          </View>
        </View>

        <Text style={styles.pullHint}>{t('cartPeekPullHint')}</Text>
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: { paddingBottom: Spacing.sm },
    restName: { ...Typography.labelLarge, color: colors.primary, fontWeight: '700', marginBottom: 2 },
    title: { ...Typography.heading3, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    itemsList: { maxHeight: 200, marginTop: Spacing.sm },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingVertical: Spacing.xs + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
    },
    thumbBox: {
      width: 48,
      height: 48,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbImg: { width: 48, height: 48 },
    itemMid: { flex: 1, minWidth: 0, gap: 2 },
    itemName: { ...Typography.bodyMedium, fontWeight: '700', color: colors.textPrimary },
    itemOpts: { ...Typography.caption, color: colors.textMuted },
    itemPrice: { ...Typography.bodySmall, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.full,
      paddingHorizontal: 4,
      paddingVertical: 2,
      gap: 2,
    },
    stepBtn: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
    stepQty: { ...Typography.bodySmall, fontWeight: '800', color: colors.textPrimary, minWidth: 16, textAlign: 'center' },
    subtotalRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.md,
      paddingTop: Spacing.xs,
    },
    subtotalLabel: { ...Typography.body, color: colors.textSecondary, fontWeight: '600' },
    subtotalValue: { ...Typography.heading3, color: colors.textPrimary, fontWeight: '800', fontVariant: ['tabular-nums'] },
    offerBox: {
      marginTop: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    offerText: { ...Typography.bodySmall, color: colors.primary, fontWeight: '700' },
    progressTrack: { height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: 6, overflow: 'hidden' },
    progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 3 },
    btnRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
    btnHalf: { flex: 1 },
    pullHint: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.sm },
  });
