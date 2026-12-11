import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import {
  MOBILE_MONEY_METHODS,
  MobileMoneyMethodConfig,
  MobileMoneyMethodCode,
} from '../../constants/paymentMethods';
import { PaymentMethodCard } from '../payments/PaymentMethodCard';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';

export interface MethodPickerProps {
  colors: ThemeColors;
  selectedMethod: MobileMoneyMethodConfig;
  onSelectMethod: (method: MobileMoneyMethodConfig) => void;
  onContinue: () => void;
  enabledMethods?: (MobileMoneyMethodCode | string)[];
}

const CANONICAL_METHOD_ORDER: MobileMoneyMethodCode[] = [
  'MPESA',
  'MIXX_BY_YAS',
  'AIRTEL_MONEY',
  'HALOPESA',
  'NMB',
  'CRDB',
];

export const MethodPicker: React.FC<MethodPickerProps> = ({
  colors,
  selectedMethod,
  onSelectMethod,
  onContinue,
  enabledMethods,
}) => {
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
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

  const displayedMethods = useMemo(() => {
    const activeCodes =
      enabledMethods && enabledMethods.length > 0
        ? enabledMethods
        : ['MPESA', 'MIXX_BY_YAS', 'AIRTEL_MONEY', 'HALOPESA'];

    const available = MOBILE_MONEY_METHODS.filter(
      (m) =>
        (activeCodes as string[]).includes(m.id) &&
        !disabledCodes.includes(m.id.toUpperCase())
    );

    return available.sort((a, b) => {
      const idxA = CANONICAL_METHOD_ORDER.indexOf(a.id);
      const idxB = CANONICAL_METHOD_ORDER.indexOf(b.id);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });
  }, [enabledMethods, disabledCodes]);

  const disabledLabels = useMemo(
    () =>
      MOBILE_MONEY_METHODS.filter((m) => disabledCodes.includes(m.id.toUpperCase())).map(
        (m) => m.displayName
      ),
    [disabledCodes]
  );

  useEffect(() => {
    if (
      disabledCodes.includes(selectedMethod.id.toUpperCase()) &&
      displayedMethods.length > 0
    ) {
      onSelectMethod(displayedMethods[0]);
    }
  }, [disabledCodes, selectedMethod, displayedMethods, onSelectMethod]);

  return (
    <View style={styles.container}>
      <Text style={styles.sectionHeading}>{t('paymentStepMethod')}</Text>
      <Text style={styles.sectionSubtitle}>{t('paymentStepMethodSub')}</Text>

      {disabledLabels.length > 0 && (
        <View style={styles.outageNotice} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={18} color={colors.warning} />
          <Text style={styles.outageNoticeText}>
            {language === 'sw'
              ? `${disabledLabels.join(', ')} haifanyi kazi kwa sasa, tumia njia nyingine`
              : `${disabledLabels.join(', ')} is currently unavailable, please use another payment method`}
          </Text>
        </View>
      )}

      <View style={styles.methodsList} accessibilityRole="radiogroup">
        {displayedMethods.map((method) => (
          <PaymentMethodCard
            key={method.id}
            method={method}
            selected={selectedMethod.id === method.id}
            onSelect={onSelectMethod}
          />
        ))}
      </View>

      <View style={styles.securityBox}>
        <Ionicons name="shield-checkmark" size={18} color={colors.success} />
        <Text style={styles.securityText}>{t('paymentSecurityPinNotice')}</Text>
      </View>

      <TouchableOpacity
        style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
        onPress={onContinue}
        activeOpacity={0.8}
        accessible={true}
        accessibilityRole="button"
        accessibilityLabel={t('paymentContinuePhone')}
      >
        <Text style={styles.primaryActionBtnText}>{t('paymentContinuePhone')}</Text>
        <Ionicons name="arrow-forward" size={18} color={colors.onPrimary || '#FFFFFF'} />
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: 14 },
    sectionHeading: { fontSize: 16, fontWeight: '800', color: colors.text },
    sectionSubtitle: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
    outageNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: Spacing.sm,
      backgroundColor: colors.warningSoft,
      borderRadius: Radii.sm,
      borderWidth: 1,
      borderColor: colors.warning,
    },
    outageNoticeText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.textPrimary, lineHeight: 17 },
    methodsList: { gap: 8, marginVertical: 4 },
    securityBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      padding: Spacing.sm,
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.sm,
      gap: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    securityText: { flex: 1, fontSize: 11.5, color: colors.textSecondary, lineHeight: 16 },
    primaryActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 14,
      borderRadius: Radii.md,
      gap: 8,
      marginTop: 4,
    },
    primaryActionBtnText: { fontSize: 15, fontWeight: '700', color: colors.onPrimary || '#FFFFFF' },
  });
