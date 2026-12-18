import { Typography } from '../../theme/typography';
import { Colors } from '../../theme/colors';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFeeRules } from '../../hooks/useFeeRules';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatTzs } from '../../utils/formatters';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { translate } from '../../i18n/translate';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { formatNumber } from '../../utils/format';

export interface FeeBreakdownProps {
  foodSubtotalTzs?: number;
  subtotalTzs?: number;
  deliveryFeeTzs?: number | null;
  serviceFeeTzs?: number | null;
  discountTzs?: number | null;
  discountTitle?: string | null;
  totalTzs: number;
  fulfillmentType?: string;
  hideDeliveryFee?: boolean;
  deliveryFeePending?: boolean;
  deliveryFromFeeTzs?: number | null;
  containerStyle?: ViewStyle;
  isRestaurantView?: boolean;
  restaurantDeliveryFeeLabel?: boolean;
  compact?: boolean;
  showDisclaimer?: boolean;
  disclaimerText?: string;
}

export const FeeBreakdown: React.FC<FeeBreakdownProps> = ({
  foodSubtotalTzs,
  subtotalTzs,
  deliveryFeeTzs,
  serviceFeeTzs,
  discountTzs,
  discountTitle,
  totalTzs,
  fulfillmentType = 'Delivery',
  hideDeliveryFee = false,
  deliveryFeePending = false,
  deliveryFromFeeTzs,
  containerStyle,
  restaurantDeliveryFeeLabel = false,
  compact = false,
  showDisclaimer = false,
  disclaimerText,
}) => {
  const effectiveSubtotal = foodSubtotalTzs ?? subtotalTzs ?? 0;
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { feeRules } = useFeeRules();

  const reducedMotion = useReducedMotion();
  const [activeFeeInfo, setActiveFeeInfo] = useState<'subtotal' | 'delivery' | 'service' | null>(null);

  // Dynamic service fee explanation built from authoritative feeRules (never hard-coded 3%, 200, 500)
  const servicePct = (feeRules.serviceFeeBps / 100);
  const minTzs = formatNumber(feeRules.serviceFeeMinTzs);
  const maxTzs = formatNumber(feeRules.serviceFeeMaxTzs);

  const serviceFeeExplanation = translate("customer.feeBreakdown.minTzsMaxTzs", language, { v0: servicePct, v1: minTzs, v2: maxTzs });

  const feeInfoTitle =
    activeFeeInfo === 'subtotal'
      ? translate('common.feeInfo.foodSubtotalTitle', language)
      : activeFeeInfo === 'delivery'
      ? translate('common.feeInfo.deliveryFeeTitle', language)
      : t('feeBreakdownServiceFeeTooltipTitle');

  const feeInfoBody =
    activeFeeInfo === 'subtotal'
      ? translate('common.feeInfo.foodSubtotal', language)
      : activeFeeInfo === 'delivery'
      ? translate('common.feeInfo.deliveryFee', language)
      : `${translate('common.feeInfo.serviceFee', language)}\n\n${serviceFeeExplanation}`;

  const isDelivery = fulfillmentType === 'Delivery';
  const showDeliveryRow = !hideDeliveryFee && isDelivery;
  const effectiveServiceFee = typeof serviceFeeTzs === 'number' ? serviceFeeTzs : 0;
  const effectiveDiscount = typeof discountTzs === 'number' ? discountTzs : 0;

  return (
    <View style={[styles.container, containerStyle]}>
      {/* 1. Food Subtotal */}
      <View style={[styles.row, compact && styles.compactRow]}>
        <View style={styles.labelWithInfo}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {t('feeBreakdownFoodSubtotal')}
          </Text>
          <TouchableOpacity
            onPress={() => setActiveFeeInfo('subtotal')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={translate('common.feeInfo.foodSubtotalTitle', language)}
            style={styles.infoIconBtn}
          >
            <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <Text style={[styles.value, { color: colors.textPrimary }]}>
          {formatTzs(effectiveSubtotal)}
        </Text>
      </View>

      {/* 2. Delivery Fee */}
      {showDeliveryRow && (
        <View style={[styles.row, compact && styles.compactRow]}>
          <View style={styles.labelWithInfo}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {restaurantDeliveryFeeLabel
                ? t('feeBreakdownDeliveryFeePaidToYou')
                : t('feeBreakdownDeliveryFee')}
            </Text>
            <TouchableOpacity
              onPress={() => setActiveFeeInfo('delivery')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={translate('common.feeInfo.deliveryFeeTitle', language)}
              style={styles.infoIconBtn}
            >
              <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.value, { color: colors.textPrimary }]}>
            {deliveryFeePending
              ? deliveryFromFeeTzs
                ? t('deliveryFromX').replace('{amount}', formatTzs(deliveryFromFeeTzs))
                : t('deliveryFeeAtCheckout')
              : typeof deliveryFeeTzs === 'number'
              ? deliveryFeeTzs === 0
                ? (translate("customer.feeBreakdown.free", language))
                : formatTzs(deliveryFeeTzs)
              : t('deliveryFeeAtCheckout')}
          </Text>
        </View>
      )}

      {/* 3. Service Fee (with interactive info explaining dynamic rule) */}
      <View style={[styles.row, compact && styles.compactRow]}>
        <View style={styles.labelWithInfo}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {t('feeBreakdownServiceFee')}
          </Text>
          <TouchableOpacity
            onPress={() => setActiveFeeInfo('service')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('feeBreakdownServiceFeeTooltipTitle')}
            style={styles.infoIconBtn}
          >
            <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>
        <Text style={[styles.value, { color: colors.textPrimary }]}>
          {effectiveServiceFee > 0 ? formatTzs(effectiveServiceFee) : 'TZS 0'}
        </Text>
      </View>

      {/* 4. Discount (when promos/discounts applied) */}
      {effectiveDiscount > 0 && (
        <View style={[styles.row, compact && styles.compactRow]}>
          <Text style={[styles.label, { color: colors.success }]}>
            {discountTitle ? `${t('feeBreakdownDiscount')} (${discountTitle})` : t('feeBreakdownDiscount')}
          </Text>
          <Text style={[styles.value, { color: colors.success, fontWeight: '700' }]}>
            -{formatTzs(effectiveDiscount)}
          </Text>
        </View>
      )}

      {/* Divider */}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* 5. Authoritative Total */}
      <View style={[styles.row, styles.totalRow]}>
        <Text style={[styles.totalLabel, { color: colors.textPrimary }]}>
          {t('feeBreakdownTotal')}
        </Text>
        <Text style={[styles.totalValue, { color: colors.primary }]}>
          {formatTzs(totalTzs)}
        </Text>
      </View>

      {showDisclaimer && (
        <Text style={[styles.disclaimerText, { color: colors.textMuted }]}>
          {disclaimerText || t('checkoutPricingDisclaimer')}
        </Text>
      )}

      {/* Fee Info Dialog / Modal */}
      <Modal
        visible={activeFeeInfo !== null}
        transparent={true}
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => setActiveFeeInfo(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setActiveFeeInfo(null)}
          accessibilityRole="button"
          accessibilityLabel={translate('common.cancel', language)}
        >
          <View
            style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalIconWrap, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name="shield-checkmark" size={20} color={colors.primary} />
              </View>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                {feeInfoTitle}
              </Text>
            </View>

            <Text style={[styles.modalBody, { color: colors.textSecondary }]}>
              {feeInfoBody}
            </Text>

            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: colors.primary }]}
              onPress={() => setActiveFeeInfo(null)}
              accessibilityRole="button"
              accessibilityLabel={translate("customer.feeBreakdown.gotIt", language)}
            >
              <Text style={[styles.modalCloseText, { color: colors.onPrimary }]}>
                {translate("customer.feeBreakdown.gotIt", language)}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingVertical: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  compactRow: {
    paddingVertical: 2,
  },
  labelWithInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoIconBtn: {
    padding: 2,
  },
  label: {
    fontSize: Typography.bodySmall.fontSize,
  },
  value: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '500',
  },
  divider: {
    height: 1,
    marginVertical: Spacing.sm,
  },
  totalRow: {
    paddingVertical: 2,
  },
  totalLabel: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
  },
  totalValue: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
  },
  disclaimerText: {
    fontSize: Typography.caption.fontSize,
    textAlign: 'center',
    marginTop: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: Radii.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    elevation: 8,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  modalIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
  },
  modalBody: {
    fontSize: Typography.bodySmall.fontSize,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  modalCloseBtn: {
    borderRadius: Radii.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
});
