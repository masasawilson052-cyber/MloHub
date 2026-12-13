import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { Button } from '../ui/Button';

export interface PhoneStepCodeProps {
  e164Phone: string;
  code: string;
  onChangeCode: (value: string) => void;
  onVerify: () => void;
  onResend: () => void;
  onChangeNumber: () => void;
  cooldownSeconds: number;
  loading: boolean;
  resending: boolean;
  error: string | null;
}

export const PhoneStepCode: React.FC<PhoneStepCodeProps> = ({
  e164Phone,
  code,
  onChangeCode,
  onVerify,
  onResend,
  onChangeNumber,
  cooldownSeconds,
  loading,
  resending,
  error,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const handleCodeInput = (val: string) => {
    const digits = val.replace(/[^0-9]/g, '').slice(0, 6);
    onChangeCode(digits);
  };

  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Ionicons name="chatbox-ellipses-outline" size={26} color={colors.primary} />
      </View>

      <Text style={styles.title}>{t('phoneAuthStep2Title')}</Text>
      <Text style={styles.subtitle}>
        {t('phoneAuthStep2Subtitle').replace('{phone}', e164Phone)}
      </Text>

      <Text style={styles.label}>{t('phoneAuthCodeLabel')}</Text>
      <TextInput
        style={[styles.codeInput, error ? styles.codeInputError : null]}
        value={code}
        onChangeText={handleCodeInput}
        placeholder={t('phoneAuthCodePlaceholder')}
        placeholderTextColor={colors.textMuted}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        returnKeyType="done"
        onSubmitEditing={onVerify}
        editable={!loading}
        accessibilityLabel={t('phoneAuthCodeLabel')}
      />

      {error && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <Button
        title={loading ? t('phoneAuthVerifyingBtn') : t('phoneAuthVerifyBtn')}
        onPress={onVerify}
        loading={loading}
        disabled={loading || code.length < 6}
        size="lg"
        fullWidth
        style={styles.verifyBtn}
      />

      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={onResend}
          disabled={cooldownSeconds > 0 || resending || loading}
          style={styles.actionBtn}
          accessibilityRole="button"
        >
          <Ionicons
            name="refresh-outline"
            size={15}
            color={cooldownSeconds > 0 ? colors.textMuted : colors.primary}
          />
          <Text
            style={[
              styles.actionText,
              cooldownSeconds > 0 ? styles.actionTextDisabled : styles.actionTextPrimary,
            ]}
          >
            {cooldownSeconds > 0
              ? t('phoneAuthResendIn').replace('{seconds}', String(cooldownSeconds))
              : t('phoneAuthResendNow')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onChangeNumber}
          disabled={loading}
          style={styles.actionBtn}
          accessibilityRole="button"
        >
          <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
          <Text style={styles.actionText}>{t('phoneAuthChangeNumber')}</Text>
        </TouchableOpacity>
      </View>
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
    codeInput: {
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      minHeight: 58,
      textAlign: 'center',
      fontSize: Typography.title.fontSize,
      fontWeight: '700',
      letterSpacing: 10,
      color: colors.text,
      paddingHorizontal: Spacing.md,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    codeInputError: {
      borderColor: colors.danger,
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
    verifyBtn: {
      marginTop: Spacing.lg,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.md,
      flexWrap: 'wrap',
      gap: Spacing.sm,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: Spacing.xs,
    },
    actionText: {
      ...Typography.caption,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    actionTextPrimary: {
      color: colors.primary,
    },
    actionTextDisabled: {
      color: colors.textMuted,
    },
  });
