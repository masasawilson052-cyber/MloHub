import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { MobileMoneyMethodConfig } from '../../constants/paymentMethods';
import {
  formatCountdownMMSS,
  maskTanzaniaPhone,
  PAYMENT_PROMPT_SECONDS,
  PAYMENT_RESEND_WAIT_SECONDS,
} from '../../utils/paymentCountdown';
import { Button, Icon } from '../ui';
import { CountdownRing } from './CountdownRing';

export interface PayWaitScreenProps {
  amountTzs: number;
  restaurantName: string;
  method: MobileMoneyMethodConfig;
  payerPhone: string;
  remainingSeconds: number;
  isPaidSuccess?: boolean;
  promptActiveMessage?: string | null;
  onResendPrompt: () => void;
  onPayAnotherWay: () => void;
}

export const PayWaitScreen: React.FC<PayWaitScreenProps> = ({
  amountTzs,
  restaurantName,
  method,
  payerPhone,
  remainingSeconds,
  isPaidSuccess = false,
  promptActiveMessage,
  onResendPrompt,
  onPayAnotherWay,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const amountStr = formatMoney(amountTzs);
  const maskedPhone = maskTanzaniaPhone(payerPhone);
  const elapsed = Math.max(0, PAYMENT_PROMPT_SECONDS - remainingSeconds);
  const resendWaitRemaining = Math.max(0, PAYMENT_RESEND_WAIT_SECONDS - elapsed);
  const canResend = resendWaitRemaining <= 0;

  if (isPaidSuccess) {
    return (
      <View style={styles.successWrap}>
        <View style={styles.successCircle}>
          <Icon name="check" size={32} color={colors.onPrimary} />
        </View>
        <Text style={styles.successText}>
          {t('payWaitPaidSuccess').replace('{name}', restaurantName)}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.topLine}>
        {t('payWaitPayingTo')
          .replace('{amount}', amountStr)
          .replace('{name}', restaurantName)}
      </Text>

      <View style={styles.ringWrap}>
        <CountdownRing
          remainingSeconds={remainingSeconds}
          totalSeconds={PAYMENT_PROMPT_SECONDS}
        />
        <Text style={styles.leftText}>
          {t('payWaitLeftToApprove').replace('{time}', formatCountdownMMSS(remainingSeconds))}
        </Text>
      </View>

      <Text style={styles.title}>{t('payWaitTitle')}</Text>
      <Text style={styles.sentTo}>
        {t('payWaitSentTo')
          .replace('{method}', method.displayName)
          .replace('{phone}', maskedPhone)}
      </Text>

      <View style={styles.stepsCard}>
        <Text style={styles.stepText}>1. {t('payWaitStep1')}</Text>
        <Text style={styles.stepText}>
          2. {t('payWaitStep2').replace('{amount}', amountStr)}
        </Text>
        <Text style={styles.stepText}>
          3. {t('payWaitStep3').replace('{method}', method.displayName)}
        </Text>
      </View>

      {promptActiveMessage ? (
        <Text style={styles.activeWarn}>{promptActiveMessage}</Text>
      ) : null}

      <Text style={styles.leaveNote}>{t('payWaitLeaveNote')}</Text>

      <TouchableOpacity
        style={styles.resendBtn}
        onPress={onResendPrompt}
        disabled={!canResend}
        accessibilityRole="button"
      >
        <Text style={[styles.resendText, !canResend && styles.resendDisabled]}>
          {canResend
            ? t('payWaitResendNow')
            : t('payWaitResendIn').replace('{time}', formatCountdownMMSS(resendWaitRemaining))}
        </Text>
      </TouchableOpacity>

      <Button
        title={t('payWaitAnotherWay')}
        onPress={onPayAnotherWay}
        variant="secondary"
        fullWidth
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { width: '100%', maxWidth: 520, alignSelf: 'center', alignItems: 'center', paddingVertical: Spacing.sm },
    topLine: { ...Typography.bodySmall, color: colors.textSecondary, textAlign: 'center' },
    ringWrap: { alignItems: 'center', marginVertical: Spacing.lg, gap: Spacing.xs },
    leftText: { ...Typography.caption, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    title: { ...Typography.heading1, color: colors.textPrimary, textAlign: 'center' },
    sentTo: { ...Typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: 4 },
    stepsCard: {
      width: '100%',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
      marginTop: Spacing.md,
    },
    stepText: { ...Typography.bodySmall, color: colors.textPrimary },
    activeWarn: { ...Typography.caption, color: colors.warning, fontWeight: '700', textAlign: 'center', marginTop: Spacing.sm },
    leaveNote: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.md },
    resendBtn: { paddingVertical: Spacing.sm, marginBottom: Spacing.xs },
    resendText: { ...Typography.labelLarge, color: colors.primary },
    resendDisabled: { color: colors.textMuted },
    successWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.xl, gap: Spacing.md },
    successCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
    successText: { ...Typography.heading3, color: colors.textPrimary, textAlign: 'center' },
  });
