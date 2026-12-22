import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { resolvePreviewDiscountTitle } from '../../utils/checkoutPriceGuard';

export interface CartBillCardProps {
  preview: ServerOrderPricingPreview | null;
}

export const CartBillCard: React.FC<CartBillCardProps> = ({ preview }) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!preview) return null;

  const discountTitle = resolvePreviewDiscountTitle(preview, language);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>{t('cartBillSubtotal')}</Text>
        <Text style={styles.value}>{formatMoney(preview.subtotalTzs)}</Text>
      </View>

      <View style={styles.row}>
        <View style={styles.labelWithTag}>
          <Text style={styles.label}>{t('cartBillDeliveryFee')}</Text>
          <View style={styles.estTag}>
            <Text style={styles.estTagText}>{t('cartBillEstimateTag')}</Text>
          </View>
        </View>
        <Text style={styles.value}>{formatMoney(preview.deliveryFeeTzs)}</Text>
      </View>

      <View style={styles.row}>
        <Text style={styles.label}>{t('cartBillServiceFee')}</Text>
        <Text style={styles.value}>{formatMoney(preview.serviceFeeTzs)}</Text>
      </View>

      {preview.discountTzs > 0 ? (
        <View style={styles.row}>
          <Text style={styles.discountLabel}>{discountTitle || t('cartBillDiscount')}</Text>
          <Text style={styles.discountVal}>- {formatMoney(preview.discountTzs)}</Text>
        </View>
      ) : null}

      <View style={styles.divider} />

      <View style={styles.row}>
        <Text style={styles.totalLabel}>{t('cartBillEstimatedTotal')}</Text>
        <Text style={styles.totalVal}>{formatMoney(preview.totalTzs)}</Text>
      </View>

      <Text style={styles.note}>{t('cartBillEstimateNote')}</Text>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginTop: Spacing.lg,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    labelWithTag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    label: { ...Typography.body, color: colors.textSecondary },
    value: { ...Typography.body, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    estTag: { backgroundColor: colors.surfaceMuted, paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radii.sm },
    estTagText: { ...Typography.caption, fontWeight: '700', color: colors.textSecondary },
    discountLabel: { ...Typography.body, color: colors.success, fontWeight: '600', flex: 1, paddingRight: Spacing.sm },
    discountVal: { ...Typography.body, color: colors.success, fontWeight: '700', fontVariant: ['tabular-nums'] },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginVertical: Spacing.xs },
    totalLabel: { ...Typography.heading3, color: colors.textPrimary },
    totalVal: { ...Typography.heading3, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    note: { ...Typography.caption, color: colors.textMuted, marginTop: Spacing.xs },
  });
