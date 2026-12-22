import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { OrderRepository } from '../../repositories/orders.repository';
import { formatCartOfferProgress, ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { formatMoney } from '../../utils/format';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { BottomSheet, Button } from '../ui';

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
    branchId,
    totalItems,
    subtotalTzs,
    estimatedTotalBillTzs,
    appliedPromoCode,
    selectedFulfillment,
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
        if (active) setPreview(res);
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

  const itemSummary = useMemo(() => {
    return items
      .map((i) => {
        const name = lang === 'sw' && i.dishNameSwahili ? i.dishNameSwahili : i.dishName;
        return i.quantity > 1 ? `${name} ×${i.quantity}` : name;
      })
      .join(', ');
  }, [items, lang]);

  const progressRatio = useMemo(() => {
    if (!offerBanner) return 0;
    if (offerBanner.tone === 'success') return 1;
    const missing = preview?.promotionWarning?.amountMissingTzs ?? 0;
    if (!missing || missing <= 0) return 0;
    const target = subtotalTzs + missing;
    return target > 0 ? Math.min(1, Math.max(0.08, subtotalTzs / target)) : 0;
  }, [offerBanner, preview?.promotionWarning?.amountMissingTzs, subtotalTzs]);

  const titleStr = t('cartPeekTitle')
    .replace('{count}', formatItemCount(totalItems, language))
    .replace('{total}', formatMoney(subtotalTzs));

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      snapPoints={[0.45, 0.92]}
      initialSnap={0}
      onSnapChange={(idx) => {
        if (idx === 1) {
          onOpenFullCart();
        }
      }}
      maxHeightRatio={0.55}
    >
      <View style={styles.container}>
        <Text style={styles.title}>{titleStr}</Text>

        <View style={styles.summaryRow}>
          <Text style={styles.itemsLine} numberOfLines={2}>
            {itemSummary}
          </Text>
          <TouchableOpacity onPress={onOpenFullCart} accessibilityRole="button">
            <Text style={styles.editLink}>{t('cartPeekEdit')}</Text>
          </TouchableOpacity>
        </View>

        {offerBanner ? (
          <View style={styles.offerBox}>
            <Text style={styles.offerText}>{offerBanner.text}</Text>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
            </View>
          </View>
        ) : null}

        <View style={styles.btnRow}>
          <View style={styles.btnHalf}>
            <Button title={t('cartPeekFullCart')} onPress={onOpenFullCart} variant="secondary" fullWidth />
          </View>
          <View style={styles.btnHalf}>
            <Button
              title={t('cartPeekCheckout').replace('{total}', formatMoney(displayTotal))}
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
    title: { ...Typography.heading3, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    summaryRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: Spacing.sm, marginTop: Spacing.xs },
    itemsLine: { ...Typography.body, color: colors.textSecondary, flex: 1 },
    editLink: { ...Typography.labelLarge, color: colors.primary },
    offerBox: {
      marginTop: Spacing.md,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    offerText: { ...Typography.bodySmall, color: colors.primary, fontWeight: '700' },
    progressTrack: { height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: 6, overflow: 'hidden' },
    progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 3 },
    btnRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.lg },
    btnHalf: { flex: 1 },
    pullHint: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.sm },
  });
