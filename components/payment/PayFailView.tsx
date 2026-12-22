import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { MobileMoneyMethodConfig } from '../../constants/paymentMethods';
import { ClassifiedPaymentFailure } from '../payments/paymentFlow';
import { shouldShowNoMoneyTaken } from '../../utils/paymentCountdown';
import { Button, Icon } from '../ui';

export interface PayFailViewProps {
  method: MobileMoneyMethodConfig;
  classifiedFailure: ClassifiedPaymentFailure | null;
  serverStatus?: string | null;
  gatewayReportedSuccess?: boolean;
  stillPendingAfterCountdown?: boolean;
  isCheckingStatus?: boolean;
  onCheckAgain: () => void;
  onTryAgain: () => void;
  onPayAnotherWay: () => void;
}

export const PayFailView: React.FC<PayFailViewProps> = ({
  method,
  classifiedFailure,
  serverStatus,
  gatewayReportedSuccess = false,
  stillPendingAfterCountdown = false,
  isCheckingStatus = false,
  onCheckAgain,
  onTryAgain,
  onPayAnotherWay,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (stillPendingAfterCountdown) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>
          {t('payFailStillChecking').replace('{method}', method.displayName)}
        </Text>
        <Text style={styles.reason}>{t('payFailStillCheckingHint')}</Text>
        <View style={styles.actions}>
          <Button
            title={t('payFailCheckAgain')}
            onPress={onCheckAgain}
            loading={isCheckingStatus}
            variant="primary"
            fullWidth
          />
          <Button
            title={t('payWaitAnotherWay')}
            onPress={onPayAnotherWay}
            variant="secondary"
            fullWidth
          />
        </View>
      </View>
    );
  }

  const reasonByCategory: Record<string, string> = {
    EXPIRED: t('payFailReasonTimeout').replace('{method}', method.displayName),
    CUSTOMER_CANCELLED: t('payFailReasonRejected'),
    INSUFFICIENT_FUNDS: t('payFailReasonInsufficient'),
    PROVIDER_ERROR: t('payFailReasonProviderDown').replace('{method}', method.displayName),
    NETWORK_ERROR: t('payFailReasonProviderDown').replace('{method}', method.displayName),
  };
  const failureCode = classifiedFailure?.code || 'UNKNOWN';
  const plainReason = reasonByCategory[failureCode] || t('payFailReasonUnknown');
  const showNoMoneyTaken = shouldShowNoMoneyTaken(serverStatus, gatewayReportedSuccess);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('payFailTitle')}</Text>
      <Text style={styles.reason}>{plainReason}</Text>

      <View style={styles.checksCard}>
        {showNoMoneyTaken ? (
          <View style={styles.checkRow}>
            <Icon name="checkFilled" size={18} color={colors.success} />
            <Text style={styles.checkText}>{t('payFailNoMoneyTaken')}</Text>
          </View>
        ) : null}
        <View style={styles.checkRow}>
          <Icon name="checkFilled" size={18} color={colors.success} />
          <Text style={styles.checkText}>{t('payFailOrderSaved')}</Text>
        </View>
      </View>

      <Text style={styles.commonReasons}>{t('payFailCommonReasons')}</Text>

      <View style={styles.actions}>
        <Button
          title={t('payFailTryAgain').replace('{method}', method.displayName)}
          onPress={onTryAgain}
          variant="primary"
          fullWidth
        />
        <Button
          title={t('payWaitAnotherWay')}
          onPress={onPayAnotherWay}
          variant="secondary"
          fullWidth
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingVertical: Spacing.sm },
    title: { ...Typography.heading1, color: colors.textPrimary },
    reason: { ...Typography.body, color: colors.textSecondary, marginTop: Spacing.xs },
    checksCard: {
      marginTop: Spacing.md,
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    checkText: { ...Typography.bodySemiBold, color: colors.textPrimary },
    commonReasons: { ...Typography.caption, color: colors.textMuted, marginTop: Spacing.md },
    actions: { gap: Spacing.sm, marginTop: Spacing.lg },
  });
