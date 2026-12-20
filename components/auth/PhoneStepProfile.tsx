import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, TextInput, StyleSheet, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { translate } from '../../i18n/translate';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { Button } from '../ui/Button';

export interface PhoneStepProfileProps {
  fullName: string;
  email: string;
  onChangeFullName: (value: string) => void;
  onChangeEmail: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  error: string | null;
}

export const PhoneStepProfile: React.FC<PhoneStepProfileProps> = ({
  fullName,
  email,
  onChangeFullName,
  onChangeEmail,
  onSubmit,
  loading,
  error,
}) => {
  const { t, language } = useLanguage();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Ionicons name="person-outline" size={26} color={colors.primary} />
      </View>

      <Text style={styles.title}>{t('phoneAuthStep3Title')}</Text>
      <Text style={styles.subtitle}>{t('phoneAuthStep3Subtitle')}</Text>

      <Text style={styles.label}>{t('phoneAuthNameLabel')} *</Text>
      <TextInput
        style={styles.input}
        value={fullName}
        onChangeText={onChangeFullName}
        placeholder={t('phoneAuthNamePlaceholder')}
        placeholderTextColor={colors.textMuted}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        editable={!loading}
        accessibilityLabel={t('phoneAuthNameLabel')}
      />

      <Text style={[styles.label, styles.emailLabel]}>{t('phoneAuthEmailOptionalLabel')}</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={onChangeEmail}
        placeholder={t('phoneAuthEmailOptionalPlaceholder')}
        placeholderTextColor={colors.textMuted}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        editable={!loading}
        accessibilityLabel={t('phoneAuthEmailOptionalLabel')}
      />

      {error && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, marginTop: Spacing.sm, lineHeight: 18 }}>
        {translate('legal.signup.acceptPrefix', lang)}{' '}
        <Text
          style={{ color: colors.primary, textDecorationLine: 'underline' }}
          onPress={() => router.push('/legal/terms' as any)}
        >
          {translate('legal.signup.termsLink', lang)}
        </Text>{' '}
        {translate('legal.signup.and', lang)}{' '}
        <Text
          style={{ color: colors.primary, textDecorationLine: 'underline' }}
          onPress={() => router.push('/legal/privacy' as any)}
        >
          {translate('legal.signup.privacyLink', lang)}
        </Text>
        .
      </Text>

      <Button
        title={loading ? t('phoneAuthSavingProfile') : t('phoneAuthFinishBtn')}
        onPress={onSubmit}
        loading={loading}
        disabled={loading}
        size="lg"
        fullWidth
        style={styles.submitBtn}
      />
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
    emailLabel: {
      marginTop: Spacing.md,
    },
    input: {
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      minHeight: 50,
      paddingHorizontal: Spacing.md,
      ...Typography.body,
      fontSize: Typography.body.fontSize,
      color: colors.text,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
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
    submitBtn: {
      marginTop: Spacing.lg,
    },
  });
