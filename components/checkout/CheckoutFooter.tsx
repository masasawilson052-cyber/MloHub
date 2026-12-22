import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { formatTanzaniaPhoneDisplay } from '../../utils/phone';
import { PaymentMethodCode } from '../../types/entities';
import { Button } from '../ui';

export interface CheckoutFooterProps {
  totalTzs: number;
  selectedMethod: PaymentMethodCode;
  methodLabel: string;
  payerPhone: string;
  disabledReason: string | null;
  isSubmitting: boolean;
  onPressPay: () => void;
  bottomInset?: number;
  inlineCard?: boolean;
}

export const CheckoutFooter: React.FC<CheckoutFooterProps> = ({
  totalTzs,
  selectedMethod,
  methodLabel,
  payerPhone,
  disabledReason,
  isSubmitting,
  onPressPay,
  bottomInset = 0,
  inlineCard = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isCash = selectedMethod === 'CASH_ON_DELIVERY';
  const totalStr = formatMoney(totalTzs);
  const phoneDisplay = payerPhone.trim() ? formatTanzaniaPhoneDisplay(payerPhone.trim()) : '';

  const hintLine = disabledReason
    ? disabledReason
    : isCash
      ? t('checkoutPromptHintCash').replace('{total}', totalStr)
      : t('checkoutPromptHintMobile')
          .replace('{method}', methodLabel)
          .replace('{phone}', phoneDisplay);

  const buttonLabel = isCash
    ? t('checkoutPlaceCashOrder')
    : t('checkoutPayWithMethod').replace('{total}', totalStr).replace('{method}', methodLabel);

  return (
    <View style={[inlineCard ? styles.inlineWrap : styles.stickyWrap, !inlineCard && { paddingBottom: Math.max(bottomInset, Spacing.md) }]}>
      <Text style={[styles.hintLine, Boolean(disabledReason) && styles.hintBlocked]} numberOfLines={2}>
        {hintLine}
      </Text>
      <Button
        title={buttonLabel}
        onPress={onPressPay}
        disabled={Boolean(disabledReason) || isSubmitting}
        loading={isSubmitting}
        variant="primary"
        fullWidth
      />
      <Text style={styles.trustLine}>{t('checkoutTrustLine')}</Text>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stickyWrap: {
      backgroundColor: colors.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.divider,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
    },
    inlineWrap: { marginTop: Spacing.xs },
    hintLine: { ...Typography.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: Spacing.xs },
    hintBlocked: { color: colors.danger, fontWeight: '700' },
    trustLine: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.xs },
  });
