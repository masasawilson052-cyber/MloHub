import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../ui/Button';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

export interface EmailPasswordLoginCardProps {
  isAdminLogin: boolean;
  isRestaurantLogin: boolean;
  emailOrPhone: string;
  password: string;
  onChangeEmailOrPhone: (val: string) => void;
  onChangePassword: (val: string) => void;
  onSubmit: () => void;
  loading: boolean;
  onUsePhoneInstead?: () => void;
}

export const EmailPasswordLoginCard: React.FC<EmailPasswordLoginCardProps> = ({
  isAdminLogin,
  isRestaurantLogin,
  emailOrPhone,
  password,
  onChangeEmailOrPhone,
  onChangePassword,
  onSubmit,
  loading,
  onUsePhoneInstead,
}) => {
  const router = useRouter();
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [showPassword, setShowPassword] = useState(false);
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  return (
    <View style={styles.formCard}>
      <View style={styles.inputGroup}>
        <Text style={styles.label}>
          {isRestaurantLogin
            ? translate("customer.emailPasswordLogin.emailOrPhoneNumber", language)
            : translate("customer.forgotpassword.emailAddress", language)}
        </Text>
        <View style={[styles.inputWrap, isEmailFocused && styles.inputWrapFocused]}>
          <Icon
            name={resolveIconName(String(isRestaurantLogin && !emailOrPhone.includes('@') ? 'call-outline' : 'mail-outline'))}
            size={18}
            color={isEmailFocused ? colors.primary : colors.textMuted}
            style={styles.inputIcon}
          />
          <TextInput
            style={styles.input}
            value={emailOrPhone}
            onChangeText={onChangeEmailOrPhone}
            onFocus={() => setIsEmailFocused(true)}
            onBlur={() => setIsEmailFocused(false)}
            placeholder={
              isRestaurantLogin
                ? translate("customer.emailPasswordLogin.nameExampleComOr", language)
                : 'name@example.com'
            }
            placeholderTextColor={colors.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>

      <View style={styles.inputGroup}>
        <Text style={styles.label}>{translate("customer.emailPasswordLogin.password", language)}</Text>
        <View style={[styles.inputWrap, isPasswordFocused && styles.inputWrapFocused]}>
          <Icon
            name="lock"
            size={18}
            color={isPasswordFocused ? colors.primary : colors.textMuted}
            style={styles.inputIcon}
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={onChangePassword}
            onFocus={() => setIsPasswordFocused(true)}
            onBlur={() => setIsPasswordFocused(false)}
            placeholder="••••••••"
            placeholderTextColor={colors.textMuted}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={onSubmit}
          />
          <TouchableOpacity accessibilityLabel="Action"
            onPress={() => setShowPassword(!showPassword)}
            style={styles.eyeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon
              name={resolveIconName(String(showPassword ? 'eye-off-outline' : 'eye-outline'))}
              size={18}
              color={isPasswordFocused ? colors.primary : colors.textMuted}
            />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.passwordHelpersRow}>
        <TouchableOpacity
          style={styles.forgotBtn}
          onPress={() =>
            router.push(
              isRestaurantLogin ? '/auth/forgot-password?type=restaurant' : '/auth/forgot-password'
            )
          }
        >
          <Text style={styles.forgotText}>
            {translate("customer.emailPasswordLogin.forgotPassword", language)}
          </Text>
        </TouchableOpacity>

        {isRestaurantLogin && (
          <TouchableOpacity
            style={styles.activateLinkBtn}
            onPress={() => router.push('/auth/activate-restaurant')}
            activeOpacity={0.8}
          >
            <Icon name="sparkles" size={13} color={colors.success} style={{ marginRight: 4 }} />
            <Text style={styles.activateLinkText}>
              {translate("customer.emailPasswordLogin.activateRestaurant", language)}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <Button
        title={
          loading
            ? translate("customer.emailPasswordLogin.signingIn", language)
            : translate("customer.emailPasswordLogin.signIn", language)
        }
        onPress={onSubmit}
        loading={loading}
        variant="primary"
        size="lg"
        fullWidth
        style={styles.signInBtn}
      />

      {!isRestaurantLogin && !isAdminLogin && onUsePhoneInstead && (
        <TouchableOpacity
          style={styles.phoneInsteadBtn}
          onPress={onUsePhoneInstead}
          accessibilityRole="button"
        >
          <Icon name="phone" size={16} color={colors.primary} />
          <Text style={styles.phoneInsteadText}>{t('phoneAuthUsePhoneInstead')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    formCard: {
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      padding: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      ...Shadows.md,
    },
    inputGroup: {
      marginBottom: Spacing.md,
    },
    label: {
      ...Typography.caption,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 6,
    },
    inputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      minHeight: 50,
      paddingHorizontal: Spacing.sm,
    },
    inputWrapFocused: {
      borderColor: colors.primary,
    },
    inputIcon: {
      marginRight: Spacing.xs,
    },
    input: {
      flex: 1,
      ...Typography.body,
      fontSize: Typography.body.fontSize,
      color: colors.text,
      paddingVertical: Spacing.sm,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    eyeBtn: {
      padding: 6,
    },
    passwordHelpersRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.md,
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    forgotBtn: {
      paddingVertical: 4,
    },
    forgotText: {
      ...Typography.caption,
      fontWeight: '600',
      color: colors.primary,
    },
    activateLinkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
    },
    activateLinkText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.success,
    },
    signInBtn: {
      marginTop: Spacing.xs,
    },
    phoneInsteadBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: Spacing.md,
      paddingVertical: Spacing.xs,
    },
    phoneInsteadText: {
      ...Typography.body,
      fontWeight: '600',
      color: colors.primary,
    },
  });
