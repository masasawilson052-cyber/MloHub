import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { Button } from '../ui/Button';
import { TurnstileWidget } from './TurnstileWidget';

export interface PhoneStepInputProps {
  phone: string;
  onChangePhone: (value: string) => void;
  onSubmit: () => void;
  onUseEmail?: () => void;
  onEmailConflictSignIn?: () => void;
  loading: boolean;
  error: string | null;
  emailConflict: boolean;
  title?: string;
  subtitle?: string;
  submitLabel?: string;
  showEmailFallback?: boolean;
  onTurnstileToken?: (_token: string) => void;
}

export const PhoneStepInput: React.FC<PhoneStepInputProps> = ({
  phone,
  onChangePhone,
  onSubmit,
  onUseEmail,
  onEmailConflictSignIn,
  loading,
  error,
  emailConflict,
  title,
  subtitle,
  submitLabel,
  showEmailFallback = true,
  onTurnstileToken,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Ionicons name="call-outline" size={26} color={colors.primary} />
      </View>

      <Text style={styles.title}>{title || t('phoneAuthStep1Title')}</Text>
      <Text style={styles.subtitle}>{subtitle || t('phoneAuthStep1Subtitle')}</Text>

      <Text style={styles.label}>{t('phoneAuthPhoneLabel')}</Text>
      <View style={[styles.inputRow, error ? styles.inputRowError : null]}>
        <View style={styles.prefixChip}>
          <Ionicons name="globe-outline" size={14} color={colors.textSecondary} />
          <Text style={styles.prefixText}>+255</Text>
        </View>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={onChangePhone}
          placeholder={t('phoneAuthPhonePlaceholder')}
          placeholderTextColor={colors.textMuted}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          editable={!loading}
          accessibilityLabel={t('phoneAuthPhoneLabel')}
        />
      </View>
      <Text style={styles.hint}>{t('phoneAuthPhoneHint')}</Text>

      <View style={styles.operatorRow}>
        <Image source={require('../../assets/payments/mpesa.png')} style={styles.operatorLogo} resizeMode="contain" />
        <Image source={require('../../assets/payments/airtel-money.png')} style={styles.operatorLogo} resizeMode="contain" />
        <Image source={require('../../assets/payments/mixx-by-yas.png')} style={styles.operatorLogo} resizeMode="contain" />
        <Image source={require('../../assets/payments/halopesa.png')} style={styles.operatorLogo} resizeMode="contain" />
      </View>

      {error && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {emailConflict && (
        <View style={styles.conflictBox}>
          <View style={styles.conflictHeader}>
            <Ionicons name="mail-outline" size={18} color={colors.warning} />
            <Text style={styles.conflictTitle}>{t('phoneAuthEmailConflictTitle')}</Text>
          </View>
          <Text style={styles.conflictBody}>{t('phoneAuthEmailConflictBody')}</Text>
          {onEmailConflictSignIn && (
            <Button
              title={t('phoneAuthSignInEmailToLink')}
              variant="secondary"
              onPress={onEmailConflictSignIn}
              style={styles.conflictBtn}
            />
          )}
        </View>
      )}

      {onTurnstileToken ? <TurnstileWidget onToken={onTurnstileToken} /> : null}

      <Button
        title={loading ? t('phoneAuthSendingCode') : submitLabel || t('phoneAuthSendCode')}
        onPress={onSubmit}
        loading={loading}
        disabled={loading}
        size="lg"
        fullWidth
        style={styles.submitBtn}
      />

      {showEmailFallback && onUseEmail && (
        <TouchableOpacity
          style={styles.emailFallbackBtn}
          onPress={onUseEmail}
          disabled={loading}
          accessibilityRole="button"
        >
          <Ionicons name="mail-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.emailFallbackText}>{t('phoneAuthUseEmailInstead')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      width: '100%',
    },
    iconCircle: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.md,
    },
    title: {
      ...Typography.H2,
      color: colors.text,
      marginBottom: Spacing.xs,
    },
    subtitle: {
      ...Typography.body,
      color: colors.textSecondary,
      marginBottom: Spacing.lg,
      lineHeight: 22,
    },
    label: {
      ...Typography.caption,
      fontWeight: '600',
      color: colors.text,
      marginBottom: Spacing.xs,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      minHeight: 52,
      paddingHorizontal: Spacing.sm,
      gap: Spacing.sm,
    },
    inputRowError: {
      borderColor: colors.danger,
    },
    prefixChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.sm,
    },
    prefixText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.text,
    },
    input: {
      flex: 1,
      ...Typography.body,
      fontSize: Typography.body.fontSize,
      color: colors.text,
      paddingVertical: Spacing.sm,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    hint: {
      ...Typography.caption,
      color: colors.textMuted,
      marginTop: 6,
    },
    operatorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 10,
    },
    operatorLogo: {
      width: 44,
      height: 24,
      borderRadius: 4,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      marginTop: Spacing.md,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.dangerSoft,
    },
    errorText: {
      ...Typography.caption,
      color: colors.danger,
      flex: 1,
    },
    conflictBox: {
      marginTop: Spacing.md,
      padding: Spacing.md,
      borderRadius: Radii.md,
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
      gap: Spacing.xs,
    },
    conflictHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    conflictTitle: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.text,
      flex: 1,
    },
    conflictBody: {
      ...Typography.caption,
      color: colors.textSecondary,
      lineHeight: 19,
    },
    conflictBtn: {
      marginTop: Spacing.xs,
    },
    submitBtn: {
      marginTop: Spacing.lg,
    },
    emailFallbackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: Spacing.md,
      paddingVertical: Spacing.sm,
    },
    emailFallbackText: {
      ...Typography.body,
      fontWeight: '600',
      color: colors.textSecondary,
    },
  });
