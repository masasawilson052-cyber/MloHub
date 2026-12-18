import { Typography } from '../../theme/typography';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { PaymentMethodCode } from '../../types/entities';
import { MOBILE_MONEY_METHODS } from '../../constants/paymentMethods';
import { PaymentProviderLogo } from '../payments/PaymentProviderLogo';
import { createOrderReviewStyles } from './orderReviewStyles';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { CashEligibilityResult, CashOnDeliveryRepository } from '../../repositories/cashOnDelivery.repository';
import { translate, pickLocalized } from '../../i18n/translate';
import { formatMoney } from '../../utils/format';

export interface CheckoutPaymentMethodSectionProps {
  colors: ThemeColors;
  selectedMethod: PaymentMethodCode;
  onSelectMethod: (method: PaymentMethodCode) => void;
  payerPhone: string;
  onChangePayerPhone: (phone: string) => void;
  branchId?: string;
  totalTzs?: number;
}

export const CheckoutPaymentMethodSection: React.FC<CheckoutPaymentMethodSectionProps> = ({
  colors,
  selectedMethod,
  onSelectMethod,
  payerPhone,
  onChangePayerPhone,
  branchId,
  totalTzs,
}) => {
  const { t, language } = useLanguage();
  const styles = createOrderReviewStyles(colors);
  const [disabledCodes, setDisabledCodes] = useState<string[]>([]);
  const [cashEligibility, setCashEligibility] = useState<CashEligibilityResult | null>(null);

  useEffect(() => {
    let active = true;
    PlatformSwitchesRepository.getPublicSwitches().then((sw) => {
      if (active) setDisabledCodes(sw.disabledPaymentMethods || []);
    });
    if (branchId) {
      CashOnDeliveryRepository.checkEligibility(branchId, totalTzs)
        .then((res) => {
          if (active) setCashEligibility(res);
        })
        .catch(() => {
          if (active) setCashEligibility(null);
        });
    }
    return () => {
      active = false;
    };
  }, [branchId, totalTzs]);

  const visibleMethods = useMemo(
    () => MOBILE_MONEY_METHODS.filter((m) => !disabledCodes.includes(m.id.toUpperCase())),
    [disabledCodes]
  );

  const disabledLabels = useMemo(
    () =>
      MOBILE_MONEY_METHODS.filter((m) => disabledCodes.includes(m.id.toUpperCase())).map(
        (m) => m.displayName
      ),
    [disabledCodes]
  );

  useEffect(() => {
    if (
      disabledCodes.includes(String(selectedMethod).toUpperCase()) &&
      visibleMethods.length > 0
    ) {
      onSelectMethod(visibleMethods[0].id as PaymentMethodCode);
    }
  }, [disabledCodes, selectedMethod, visibleMethods, onSelectMethod]);

  return (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionLabel}>{t('paymentStepMethod')}</Text>

      {disabledLabels.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            padding: 10,
            borderRadius: 8,
            backgroundColor: colors.warningSoft,
            borderWidth: 1,
            borderColor: colors.warning,
            marginBottom: 10,
          }}
        >
          <Ionicons name="alert-circle" size={16} color={colors.warning} />
          <Text style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, fontWeight: '600', color: colors.textPrimary }}>
            {translate("customer.checkoutPaymentMethod.isCurrentlyUnavailablePlease", language, { v0: disabledLabels.join(', ') })}
          </Text>
        </View>
      )}

      {cashEligibility?.customer_blocked ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            padding: 10,
            borderRadius: 8,
            backgroundColor: colors.warningSoft,
            borderWidth: 1,
            borderColor: colors.warning,
            marginBottom: 10,
          }}
        >
          <Ionicons name="information-circle-outline" size={16} color={colors.warning} />
          <Text style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary }}>
            {pickLocalized(
              language,
              cashEligibility.blocked_reason_en || '',
              cashEligibility.blocked_reason_sw || ''
            )}
          </Text>
        </View>
      ) : null}

      {cashEligibility?.eligible ? (
        <TouchableOpacity
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 12,
            borderRadius: 10,
            borderWidth: 1.5,
            borderColor:
              selectedMethod === ('CASH_ON_DELIVERY' as PaymentMethodCode)
                ? colors.primary
                : colors.border,
            backgroundColor: colors.card,
            marginBottom: 10,
            width: '100%',
          }}
          onPress={() => onSelectMethod('CASH_ON_DELIVERY' as PaymentMethodCode)}
          activeOpacity={0.8}
        >
          <Ionicons name="cash-outline" size={20} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
              {translate('cash.checkout.optionTitle', language)}
            </Text>
            {typeof totalTzs === 'number' && totalTzs > 0 ? (
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                {translate('cash.checkout.optionSub', language, { amount: formatMoney(totalTzs) })}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={styles.paymentMethodsGrid}>
        {visibleMethods.map((pm) => (
          <TouchableOpacity
            key={pm.id}
            style={[styles.pmCard, selectedMethod === pm.id && styles.pmCardSelected]}
            onPress={() => onSelectMethod(pm.id as PaymentMethodCode)}
          >
            <PaymentProviderLogo methodCode={pm.id} size={45} />
            <Text style={[styles.pmLabel, selectedMethod === pm.id && styles.pmLabelSelected]}>
              {pm.displayName}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.inputGroup}>
        <Text style={styles.inputLabel}>{t('paymentPhoneLabel')}</Text>
        <TextInput
          style={styles.textInput}
          value={payerPhone}
          onChangeText={onChangePayerPhone}
          keyboardType="phone-pad"
          placeholder="07XX XXX XXX"
          placeholderTextColor={colors.inputPlaceholder}
        />
      </View>
    </View>
  );
};
