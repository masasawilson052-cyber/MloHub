import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { MOBILE_MONEY_METHODS } from '../../constants/paymentMethods';
import { PaymentMethodCode } from '../../types/entities';
import { PaymentProviderLogo } from '../payments/PaymentProviderLogo';
import { Button } from '../ui';

export interface ProviderDownListProps {
  downMethodCode: PaymentMethodCode;
  downMethodName: string;
  selectedMethod: PaymentMethodCode;
  onSelectMethod: (_code: PaymentMethodCode) => void;
  cashAllowed?: boolean;
  restaurantName?: string;
  onConfirmMethod: () => void;
}

export const ProviderDownList: React.FC<ProviderDownListProps> = ({
  downMethodCode,
  downMethodName,
  selectedMethod,
  onSelectMethod,
  cashAllowed = false,
  restaurantName = '',
  onConfirmMethod,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const selectedConfig = MOBILE_MONEY_METHODS.find((m) => m.id === selectedMethod);
  const selectedLabel =
    selectedMethod === 'CASH_ON_DELIVERY'
      ? t('paymentMethodCash') || 'Cash'
      : selectedConfig?.displayName || selectedMethod;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('payDownTitle')}</Text>
      <Text style={styles.note}>{t('payDownNote').replace('{method}', downMethodName)}</Text>

      <View style={styles.list}>
        {MOBILE_MONEY_METHODS.map((m) => {
          const isDown = m.id === downMethodCode;
          const active = selectedMethod === m.id;
          return (
            <TouchableOpacity
              key={m.id}
              style={[styles.row, active && styles.rowActive, isDown && styles.rowDown]}
              onPress={() => !isDown && onSelectMethod(m.id as PaymentMethodCode)}
              disabled={isDown}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled: isDown }}
            >
              <PaymentProviderLogo methodCode={m.id} size={28} />
              <Text style={styles.rowTitle}>{m.displayName}</Text>
              {isDown ? (
                <View style={styles.downBadge}>
                  <Text style={styles.downBadgeText}>{t('payDownBadge')}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}

        {cashAllowed ? (
          <TouchableOpacity
            style={[styles.row, selectedMethod === 'CASH_ON_DELIVERY' && styles.rowActive]}
            onPress={() => onSelectMethod('CASH_ON_DELIVERY')}
            accessibilityRole="radio"
            accessibilityState={{ checked: selectedMethod === 'CASH_ON_DELIVERY' }}
          >
            <PaymentProviderLogo methodCode="CASH_ON_DELIVERY" size={28} />
            <View style={styles.cashMeta}>
              <Text style={styles.rowTitle}>{t('paymentMethodCash') || 'Cash'}</Text>
              <Text style={styles.cashSub}>
                {t('payDownCashAccepted').replace('{name}', restaurantName)}
              </Text>
            </View>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.ctaWrap}>
        <Button
          title={t('payDownPayWith').replace('{method}', selectedLabel)}
          onPress={onConfirmMethod}
          disabled={selectedMethod === downMethodCode}
          variant="primary"
          fullWidth
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: { paddingVertical: Spacing.sm },
    title: { ...Typography.heading2, color: colors.textPrimary },
    note: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: Spacing.xs, marginBottom: Spacing.md },
    list: { gap: Spacing.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    rowActive: {
      borderColor: colors.primary,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    rowDown: { opacity: 0.6 },
    rowTitle: { ...Typography.bodySemiBold, color: colors.textPrimary, flex: 1 },
    downBadge: {
      backgroundColor: colors.warningSoft,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    downBadgeText: { ...Typography.caption, fontWeight: '700', color: colors.warning },
    cashMeta: { flex: 1 },
    cashSub: { ...Typography.caption, color: colors.textSecondary },
    ctaWrap: { marginTop: Spacing.lg },
  });
