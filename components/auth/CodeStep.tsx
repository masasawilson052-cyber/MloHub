import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatCountdownMMSS, maskTanzaniaPhone } from '../../utils/paymentCountdown';
import { CodeBoxes } from './CodeBoxes';
import { NoCodeSheet } from './NoCodeSheet';
import { PhoneSignInErrorCode } from './usePhoneSignIn';

export interface CodeStepProps {
  e164Phone: string;
  code: string;
  onChangeCode: (_txt: string) => void;
  onChangeNumber: () => void;
  isVerifying: boolean;
  cooldownSeconds: number;
  errorCode: PhoneSignInErrorCode;
  errorMessage: string | null;
  onResendSms: () => void;
}

export const CodeStep: React.FC<CodeStepProps> = ({
  e164Phone,
  code,
  onChangeCode,
  onChangeNumber,
  isVerifying,
  cooldownSeconds,
  errorCode,
  errorMessage,
  onResendSms,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [noCodeOpen, setNoCodeOpen] = useState(false);

  const masked = maskTanzaniaPhone(e164Phone);
  const hasError = errorCode === 'CODE_MISMATCH' || errorCode === 'CODE_EXPIRED';

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('authCodeTitle')}</Text>

      <View style={styles.sentRow}>
        <Text style={styles.sentText}>{t('authCodeSentTo').replace('{phone}', masked)}</Text>
        <TouchableOpacity onPress={onChangeNumber} accessibilityRole="button">
          <Text style={styles.changeLink}>{t('authCodeChange')}</Text>
        </TouchableOpacity>
      </View>

      <CodeBoxes
        value={code}
        onChangeText={onChangeCode}
        hasError={hasError}
        disabled={isVerifying}
      />

      {isVerifying ? <Text style={styles.checking}>{t('authCodeChecking')}</Text> : null}

      {errorMessage ? (
        <View style={styles.errBox}>
          <Text style={styles.errTitle}>{errorMessage}</Text>
          {errorCode === 'CODE_MISMATCH' ? (
            <Text style={styles.errHint}>{t('authCodeWrongHint')}</Text>
          ) : null}
          {hasError ? (
            <TouchableOpacity onPress={onResendSms} accessibilityRole="button">
              <Text style={styles.sendNewLink}>{t('authCodeSendNew')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <TouchableOpacity
        style={styles.resendWrap}
        onPress={() => setNoCodeOpen(true)}
        accessibilityRole="button"
      >
        <Text style={styles.resendText}>
          {cooldownSeconds > 0
            ? t('authCodeResendIn').replace('{time}', formatCountdownMMSS(cooldownSeconds))
            : t('authCodeResendLink')}
        </Text>
      </TouchableOpacity>

      <Text style={styles.autoNote}>{t('authCodeAutoCheck')}</Text>

      <NoCodeSheet
        visible={noCodeOpen}
        onClose={() => setNoCodeOpen(false)}
        maskedPhone={masked}
        cooldownSeconds={cooldownSeconds}
        onSendAgain={() => {
          setNoCodeOpen(false);
          onResendSms();
        }}
        onChangeNumber={() => {
          setNoCodeOpen(false);
          onChangeNumber();
        }}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { width: '100%' },
    title: { ...Typography.heading2, color: colors.textPrimary },
    sentRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: 4, marginBottom: Spacing.lg, flexWrap: 'wrap' },
    sentText: { ...Typography.bodySmall, color: colors.textSecondary },
    changeLink: { ...Typography.labelLarge, color: colors.primary },
    checking: { ...Typography.caption, color: colors.primary, fontWeight: '700', marginTop: Spacing.sm, textAlign: 'center' },
    errBox: { marginTop: Spacing.md, gap: 4 },
    errTitle: { ...Typography.bodySmall, color: colors.danger, fontWeight: '700' },
    errHint: { ...Typography.caption, color: colors.textSecondary },
    sendNewLink: { ...Typography.labelLarge, color: colors.primary, marginTop: 4 },
    resendWrap: { marginTop: Spacing.lg, alignItems: 'center', paddingVertical: Spacing.xs },
    resendText: { ...Typography.labelLarge, color: colors.primary },
    autoNote: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.xs },
  });
