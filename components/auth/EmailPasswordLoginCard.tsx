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
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../ui/Button';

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
  const styles = createStyles(colors);

  const [showPassword, setShowPassword] = useState(false);
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  return (
    <View style={styles.formCard}>
      <View style={styles.inputGroup}>
        <Text style={styles.label}>
          {isRestaurantLogin
            ? language === 'sw'
              ? 'Barua Pepe au Namba ya Simu'
              : 'Email or Phone Number'
            : language === 'sw'
            ? 'Barua Pepe'
            : 'Email Address'}
        </Text>
        <View style={[styles.inputWrap, isEmailFocused && styles.inputWrapFocused]}>
          <Ionicons
            name={isRestaurantLogin && !emailOrPhone.includes('@') ? 'call-outline' : 'mail-outline'}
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
                ? language === 'sw'
                  ? 'email au namba ya simu (+255...)'
                  : 'name@example.com or +255...'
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
        <Text style={styles.label}>{language === 'sw' ? 'Nenosiri' : 'Password'}</Text>
        <View style={[styles.inputWrap, isPasswordFocused && styles.inputWrapFocused]}>
          <Ionicons
            name="lock-closed-outline"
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
          <TouchableOpacity
            onPress={() => setShowPassword(!showPassword)}
            style={styles.eyeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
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
            {language === 'sw' ? 'Umesahau nenosiri?' : 'Forgot password?'}
          </Text>
        </TouchableOpacity>

        {isRestaurantLogin && (
          <TouchableOpacity
            style={styles.activateLinkBtn}
            onPress={() => router.push('/auth/activate-restaurant')}
            activeOpacity={0.8}
          >
            <Ionicons name="sparkles" size={13} color={colors.success} style={{ marginRight: 4 }} />
            <Text style={styles.activateLinkText}>
              {language === 'sw' ? 'Washa Akaunti ya Mgahawa' : 'Activate Restaurant'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <Button
        title={
          loading
            ? language === 'sw'
              ? 'Inaingia...'
              : 'Signing In...'
            : language === 'sw'
            ? 'Ingia'
            : 'Sign In'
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
          <Ionicons name="call-outline" size={16} color={colors.primary} />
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
      fontSize: 15,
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
