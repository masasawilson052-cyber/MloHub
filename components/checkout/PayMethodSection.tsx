import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { MOBILE_MONEY_METHODS } from '../../constants/paymentMethods';
import { PaymentMethodCode } from '../../types/entities';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { CashEligibilityResult, CashOnDeliveryRepository } from '../../repositories/cashOnDelivery.repository';
import { PaymentProviderLogo } from '../payments/PaymentProviderLogo';
import { formatTanzaniaPhoneDisplay, isValidTanzaniaPhone } from '../../utils/phone';
import { pickLocalized } from '../../i18n/translate';
import { Button } from '../ui';

export interface PayMethodSectionProps {
  layoutMode: 'A' | 'B';
  expanded: boolean;
  onToggleExpand: () => void;
  onDone?: () => void;
  selectedMethod: PaymentMethodCode;
  onSelectMethod: (_method: PaymentMethodCode) => void;
  payerPhone: string;
  onChangePayerPhone: (_phone: string) => void;
  branchId?: string;
  totalTzs?: number;
  usedLastTime?: boolean;
  stepNumber?: number;
}

export const PayMethodSection: React.FC<PayMethodSectionProps> = ({
  layoutMode,
  expanded,
  onToggleExpand,
  onDone,
  selectedMethod,
  onSelectMethod,
  payerPhone,
  onChangePayerPhone,
  branchId,
  totalTzs,
  usedLastTime = false,
  stepNumber,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [disabledCodes, setDisabledCodes] = useState<string[]>([]);
  const [cashEligibility, setCashEligibility] = useState<CashEligibilityResult | null>(null);

  useEffect(() => {
    let active = true;
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        if (active) setDisabledCodes(sw.disabledPaymentMethods || []);
      })
      .catch(() => {});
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

  const selectedMeta = visibleMethods.find((m) => m.id === selectedMethod) || visibleMethods[0];
  const isCash = selectedMethod === 'CASH_ON_DELIVERY';
  const phoneInvalid = !isCash && payerPhone.trim().length > 0 && !isValidTanzaniaPhone(payerPhone.trim());

  const baseTitle = layoutMode === 'B' ? t('checkoutPayWith') : t('checkoutHowToPayTitle');
  const titleText = stepNumber ? `${stepNumber}. ${baseTitle}` : baseTitle;

  if (!expanded) {
    const methodLabel = isCash ? (t('paymentMethodCash') || 'Cash') : (selectedMeta?.displayName || selectedMethod);
    const phonePart = !isCash && payerPhone.trim() ? ` · ${formatTanzaniaPhoneDisplay(payerPhone.trim())}` : '';
    const lastPart = layoutMode === 'B' && usedLastTime ? ` · ${t('checkoutUsedLastTime')}` : '';
    return (
      <TouchableOpacity style={styles.card} onPress={onToggleExpand} accessibilityRole="button">
        <View style={styles.headerRow}>
          <Text style={styles.title}>{titleText}</Text>
          <Text style={styles.actionText}>
            {layoutMode === 'B' ? t('checkoutChangeAction') : t('checkoutEditAction')}
          </Text>
        </View>
        <Text style={styles.collapsedText}>{`${methodLabel}${phonePart}${lastPart}`}</Text>
      </TouchableOpacity>
    );
  }

  const cashAllowed = Boolean(cashEligibility?.eligible);
  const cashReason = cashEligibility && !cashEligibility.eligible
    ? pickLocalized(language === 'sw' ? 'sw' : 'en', cashEligibility.blocked_reason_en, cashEligibility.blocked_reason_sw) || t('checkoutCashUnavailable')
    : null;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{titleText}</Text>
        {layoutMode === 'B' ? (
          <TouchableOpacity onPress={onToggleExpand} accessibilityRole="button">
            <Text style={styles.actionText}>{t('commonDone') || 'Done'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.grid}>
        {visibleMethods.map((m) => {
          const active = selectedMethod === m.id;
          return (
            <TouchableOpacity
              key={m.id}
              style={[styles.tile, active && styles.tileActive]}
              onPress={() => onSelectMethod(m.id as PaymentMethodCode)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
            >
              <PaymentProviderLogo methodCode={m.id as any} size={28} />
              <Text style={[styles.tileText, active && styles.tileTextActive]} numberOfLines={1}>
                {m.displayName}
              </Text>
            </TouchableOpacity>
          );
        })}

        {cashAllowed ? (
          <TouchableOpacity
            style={[styles.tile, isCash && styles.tileActive]}
            onPress={() => onSelectMethod('CASH_ON_DELIVERY')}
            accessibilityRole="radio"
            accessibilityState={{ checked: isCash }}
          >
            <PaymentProviderLogo methodCode="CASH_ON_DELIVERY" size={28} />
            <Text style={[styles.tileText, isCash && styles.tileTextActive]}>{t('paymentMethodCash') || 'Cash'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {cashReason ? <Text style={styles.cashNotice}>{cashReason}</Text> : null}

      {!isCash ? (
        <View style={styles.phoneWrap}>
          <View style={styles.phoneInputRow}>
            <Text style={styles.prefix}>+255</Text>
            <TextInput
              style={styles.phoneInput}
              value={payerPhone}
              onChangeText={onChangePayerPhone}
              placeholder="754 123 456"
              placeholderTextColor={colors.inputPlaceholder}
              keyboardType="phone-pad"
            />
          </View>
          {phoneInvalid ? (
            <Text style={styles.errorText}>
              {t('checkoutBlockEnterPhone').replace('{method}', selectedMeta?.displayName || 'mobile')}
            </Text>
          ) : (
            <Text style={styles.helperText}>{t('checkoutPhoneHelper')}</Text>
          )}
        </View>
      ) : null}

      {layoutMode === 'A' && onDone ? (
        <View style={styles.doneBtnWrap}>
          <Button
            title={t('checkoutContinueBtn')}
            onPress={onDone}
            disabled={!isCash && !isValidTanzaniaPhone(payerPhone.trim())}
            variant="secondary"
            fullWidth
          />
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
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
    actionText: { ...Typography.labelLarge, color: colors.primary },
    collapsedText: { ...Typography.bodySmall, color: colors.textSecondary },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.xs },
    tile: {
      width: '31%',
      minWidth: 96,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.xs,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.surfaceMuted,
    },
    tileActive: {
      borderColor: colors.primary,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    tileText: { ...Typography.caption, fontWeight: '700', color: colors.textSecondary },
    tileTextActive: { color: colors.primary },
    cashNotice: { ...Typography.caption, color: colors.textMuted, marginTop: Spacing.xs },
    phoneWrap: { marginTop: Spacing.md },
    phoneInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      height: 46,
      paddingHorizontal: Spacing.sm,
      gap: Spacing.xs,
    },
    prefix: { ...Typography.bodySemiBold, color: colors.textSecondary },
    phoneInput: { flex: 1, ...Typography.body, color: colors.textPrimary },
    helperText: { ...Typography.caption, color: colors.textSecondary, marginTop: 4 },
    errorText: { ...Typography.caption, color: colors.danger, marginTop: 4 },
    doneBtnWrap: { marginTop: Spacing.md },
  });
