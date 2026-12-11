import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { PaymentMethodCode } from '../../db/types';
import { MOBILE_MONEY_METHODS } from '../../constants/paymentMethods';
import { PaymentProviderLogo } from '../payments/PaymentProviderLogo';
import { createOrderReviewStyles } from './orderReviewStyles';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';

export interface CheckoutPaymentMethodSectionProps {
  colors: ThemeColors;
  selectedMethod: PaymentMethodCode;
  onSelectMethod: (method: PaymentMethodCode) => void;
  payerPhone: string;
  onChangePayerPhone: (phone: string) => void;
}

export const CheckoutPaymentMethodSection: React.FC<CheckoutPaymentMethodSectionProps> = ({
  colors,
  selectedMethod,
  onSelectMethod,
  payerPhone,
  onChangePayerPhone,
}) => {
  const { t, language } = useLanguage();
  const styles = createOrderReviewStyles(colors);
  const [disabledCodes, setDisabledCodes] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    PlatformSwitchesRepository.getPublicSwitches().then((sw) => {
      if (active) setDisabledCodes(sw.disabledPaymentMethods || []);
    });
    return () => {
      active = false;
    };
  }, []);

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
          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: colors.textPrimary }}>
            {language === 'sw'
              ? `${disabledLabels.join(', ')} haifanyi kazi kwa sasa, tumia njia nyingine`
              : `${disabledLabels.join(', ')} is currently unavailable, please use another method`}
          </Text>
        </View>
      )}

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
