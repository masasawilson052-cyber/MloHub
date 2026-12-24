import React, { useMemo } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { isCustomerOnlyApp } from '../../lib/appVariant';
import { formatTanzaniaLocalPhoneInput } from '../../services/phoneAuth.service';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Button } from '../ui';
import { TurnstileWidget } from './TurnstileWidget';

export interface PhoneNumberStepProps {
  phoneInput: string;
  onChangePhone: (_txt: string) => void;
  onSubmit: () => void;
  isSending: boolean;
  errorMessage?: string | null;
  onCaptchaToken: (_token: string) => void;
  turnstileResetKey: number;
  showStaffEmailLink?: boolean;
}

export const PhoneNumberStep: React.FC<PhoneNumberStepProps> = ({
  phoneInput,
  onChangePhone,
  onSubmit,
  isSending,
  errorMessage,
  onCaptchaToken,
  turnstileResetKey,
  showStaffEmailLink = true,
}) => {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const showEmailStaffLink = showStaffEmailLink && Platform.OS === 'web' && !isCustomerOnlyApp();

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('authPhoneTitle')}</Text>

      <View style={styles.inputRow}>
        <Text style={styles.prefix}>+255</Text>
        <TextInput
          style={styles.input}
          value={phoneInput}
          onChangeText={(txt) => onChangePhone(formatTanzaniaLocalPhoneInput(txt))}
          placeholder="754 123 321"
          placeholderTextColor={colors.inputPlaceholder}
          keyboardType="phone-pad"
          autoFocus
          accessibilityLabel={t('authPhoneTitle')}
        />
      </View>

      <Text style={styles.helper}>{t('authPhoneHelper')}</Text>
      {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}

      {Platform.OS === 'web' ? (
        <View style={styles.captchaWrap} key={turnstileResetKey}>
          <TurnstileWidget onToken={onCaptchaToken} resetKey={turnstileResetKey} />
        </View>
      ) : null}

      <View style={styles.ctaWrap}>
        <Button
          title={t('authSendCodeSms')}
          onPress={onSubmit}
          loading={isSending}
          disabled={!phoneInput.trim() || isSending}
          variant="primary"
          fullWidth
        />
      </View>

      <Text style={styles.legalLine}>
        {t('authTermsPrefix')}{' '}
        <Text style={styles.legalLink} onPress={() => router.push('/legal/terms')}>
          {t('authTermsWord')}
        </Text>{' '}
        {t('authAndWord')}{' '}
        <Text style={styles.legalLink} onPress={() => router.push('/legal/privacy')}>
          {t('authPrivacyWord')}
        </Text>
      </Text>

      {showEmailStaffLink ? (
        <TouchableOpacity
          style={styles.staffBtn}
          onPress={() => router.push('/auth/login?mode=email&staff=1' as any)}
          accessibilityRole="button"
        >
          <Text style={styles.staffText}>{t('authStaffEmailLink')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { width: '100%' },
    title: { ...Typography.heading2, color: colors.textPrimary, marginBottom: Spacing.md },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBackground,
      borderWidth: 1.5,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      height: 52,
      paddingHorizontal: Spacing.md,
      gap: Spacing.sm,
    },
    prefix: { ...Typography.bodySemiBold, color: colors.textPrimary },
    input: { flex: 1, ...Typography.bodyLarge, color: colors.textPrimary },
    helper: { ...Typography.caption, color: colors.textSecondary, marginTop: Spacing.xs },
    error: { ...Typography.caption, color: colors.danger, fontWeight: '700', marginTop: Spacing.xs },
    captchaWrap: { marginTop: Spacing.sm },
    ctaWrap: { marginTop: Spacing.lg },
    legalLine: { ...Typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.md },
    legalLink: { color: colors.primary, fontWeight: '700' },
    staffBtn: { marginTop: Spacing.lg, alignItems: 'center', paddingVertical: Spacing.xs },
    staffText: { ...Typography.caption, color: colors.textSecondary },
  });
