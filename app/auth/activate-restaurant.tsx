import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, Radii, Typography, Shadows } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { OtpApi } from '../../services/api/OtpApi';
import { OtpInput } from '../../components/ui/OtpInput';
import { normalizeTanzanianPhone } from '../../utils/phoneNormalization';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { supabase } from '../../lib/supabase';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export default function ActivateRestaurantScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { language } = useLanguage();
  const { login } = useAuth();

  const [step, setStep] = useState<'PHONE' | 'OTP' | 'PASSWORD'>('PHONE');
  const [phone, setPhone] = useState('+255 ');
  const [detectedCarrier, setDetectedCarrier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Step 1: Request Activation Code
  const handleRequestCode = async () => {
    setErrorMessage(null);
    const norm = normalizeTanzanianPhone(phone);
    if (!norm.valid) {
      setErrorMessage(
        norm.error ||
          (translate("customer.activaterestaurant.pleaseEnterAValid", language))
      );
      return;
    }

    setDetectedCarrier(norm.carrier);
    setIsLoading(true);
    try {
      const res = await OtpApi.sendOtp(
        norm.e164,
        'RESTAURANT_ONBOARDING',
        language
      );

      if (res.success) {
        setStep('OTP');
      } else {
        setErrorMessage(res.error || res.message);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to send activation code.');
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2: Handle OTP Completion
  const handleOtpComplete = async (code: string) => {
    setErrorMessage(null);
    setOtpCode(code);
    setIsLoading(true);
    try {
      const norm = normalizeTanzanianPhone(phone);
      const res = await OtpApi.verifyOtp(norm.e164, code);
      if (res.success) {
        setStep('PASSWORD');
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  // Step 3: Set Secure Password and Activate
  const handleSetPassword = async () => {
    setErrorMessage(null);
    if (!password || password.length < 10) {
      setErrorMessage(
        translate("customer.activaterestaurant.passwordMustBeAt", language)
      );
      return;
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
      setErrorMessage(
        translate("customer.activaterestaurant.passwordMustContainUppercase", language)
      );
      return;
    }
    if (!/[0-9]/.test(password)) {
      setErrorMessage(
        translate("customer.activaterestaurant.passwordMustContainAt", language)
      );
      return;
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      setErrorMessage(
        translate("customer.activaterestaurant.passwordMustContainAt2", language)
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage(
        translate("customer.activaterestaurant.passwordsDoNotMatch", language)
      );
      return;
    }

    setIsLoading(true);
    try {
      const norm = normalizeTanzanianPhone(phone);
      if ((process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && runtimeConfig.allowLocalDataFallbacks) {
        const { DemoAuthAdapter } = require('../../services/demo/DemoAuthAdapter');
        const { CryptoEngine } = require('../../db/auth/crypto');
        const db = DemoAuthAdapter.getSnapshot();
        let user = (db.users || []).find(
          (u: any) => normalizeTanzanianPhone(u.phone).e164 === norm.e164
        );

        if (!user) {
          const app = (db.restaurantApplications || []).find(
            (a: any) => normalizeTanzanianPhone(a.ownerPhone || a.owner_phone || '').e164 === norm.e164
          );
          if (app) {
            user = {
              id: app.applicantUserId || `usr_chef_${Date.now()}`,
              fullName: app.ownerName,
              email: app.ownerEmail || `${norm.e164.replace('+', '')}@mlohub.vendor`,
              phone: norm.e164,
              passwordHash: CryptoEngine.hashPassword(password),
              role: 'RESTAURANT_OWNER',
              roles: ['RESTAURANT_OWNER'],
              activeRole: 'RESTAURANT_OWNER',
              activeWorkspace: 'RESTAURANT_OWNER',
              status: 'ACTIVE',
              isPhoneVerified: true,
              phoneVerifiedAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            db.users = db.users || [];
            db.users.push(user);
          }
        }

        if (!user) {
          throw new Error(
            translate("customer.activaterestaurant.noVendorOwnerAccount", language)
          );
        }

        const newHash = CryptoEngine.hashPassword(password);
        user.passwordHash = newHash;
        user.isPhoneVerified = true;
        user.phoneVerifiedAt = new Date().toISOString();
        user.securityPin = undefined;

        setSuccessMessage(
          translate("customer.activaterestaurant.accountActivatedSuccessfullyLogging", language)
        );

        await login({ emailOrPhone: user.email || norm.e164, password });
      } else {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session) {
          const { error } = await supabase.auth.updateUser({ password });
          if (error) throw error;
        } else {
          const { data: profile } = await supabase
            .from('profiles')
            .select('email')
            .eq('phone', norm.e164)
            .maybeSingle();

          if (!profile?.email) {
            throw new Error(
              translate("customer.activaterestaurant.noRegisteredRestaurantProfile", language)
            );
          }

          throw new Error(
            translate("customer.activaterestaurant.pleaseUseYourRegistered", language, { v0: profile.email })
          );
        }

        setSuccessMessage(
          translate("customer.activaterestaurant.accountActivatedSuccessfullyLogging", language)
        );

        await login({ emailOrPhone: norm.e164, password });
      }

      setTimeout(() => {
        router.replace('/restaurant-portal');
      }, 800);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Activation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* Header Bar */}
          <View style={styles.headerBar}>
            <TouchableOpacity accessibilityLabel="Back"
              style={styles.backBtn}
              onPress={() => router.back()}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="arrow-back" size={20} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>
              {translate("customer.activaterestaurant.activateRestaurant", language)}
            </Text>
            <View style={{ width: 40 }} />
          </View>

          {/* Hero Banner */}
          <View style={styles.heroCard}>
            <View style={styles.iconCircle}>
              <Ionicons name="storefront-outline" size={32} color={colors.primary} />
            </View>
            <Text style={styles.heroTitle}>
              {translate("customer.activaterestaurant.activateRestaurantPortal", language)}
            </Text>
            <Text style={styles.heroSubtitle}>
              {translate("customer.activaterestaurant.verifyYourRegisteredPhone", language)}
            </Text>
          </View>

          {/* Error Banner */}
          {errorMessage ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color={colors.error} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {/* Success Banner */}
          {successMessage ? (
            <View style={styles.successBox}>
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              <Text style={styles.successText}>{successMessage}</Text>
            </View>
          ) : null}

          {/* STEP 1: Enter Phone */}
          {step === 'PHONE' && (
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>
                {translate("customer.activaterestaurant.ownerPhoneNumber", language)}
              </Text>
              <View style={styles.inputRow}>
                <Ionicons name="call-outline" size={20} color={colors.textSecondary} />
                <TextInput
                  style={styles.input}
                  placeholder="+255 7XX XXX XXX"
                  placeholderTextColor={colors.inputPlaceholder}
                  keyboardType="phone-pad"
                  value={phone}
                  onChangeText={setPhone}
                  editable={!isLoading}
                />
              </View>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleRequestCode}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <>
                    <Text style={styles.primaryBtnText}>
                      {translate("customer.activaterestaurant.sendSmsActivationCode", language)}
                    </Text>
                    <Ionicons name="arrow-forward" size={18} color={colors.onPrimary} />
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* STEP 2: Enter 6-Digit OTP */}
          {step === 'OTP' && (
            <View style={styles.card}>
              <OtpInput
                phone={phone}
                carrierName={detectedCarrier}
                onComplete={handleOtpComplete}
                onResend={handleRequestCode}
                isLoading={isLoading}
                error={errorMessage}
                language={language}
              />
            </View>
          )}

          {/* STEP 3: Set Secure Password */}
          {step === 'PASSWORD' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {translate("customer.activaterestaurant.setYourSecurePassword", language)}
              </Text>

              <Text style={styles.fieldLabel}>
                {translate("customer.activaterestaurant.newPassword", language)}
              </Text>
              <View style={styles.inputRow}>
                <Ionicons name="lock-closed-outline" size={20} color={colors.textSecondary} />
                <TextInput
                  style={styles.input}
                  placeholder="••••••••"
                  placeholderTextColor={colors.inputPlaceholder}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={setPassword}
                  editable={!isLoading}
                />
                <TouchableOpacity accessibilityLabel="Action" onPress={() => setShowPassword(!showPassword)}>
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>
                {translate("customer.activaterestaurant.confirmPassword", language)}
              </Text>
              <View style={styles.inputRow}>
                <Ionicons name="lock-closed-outline" size={20} color={colors.textSecondary} />
                <TextInput
                  style={styles.input}
                  placeholder="••••••••"
                  placeholderTextColor={colors.inputPlaceholder}
                  secureTextEntry={!showPassword}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  editable={!isLoading}
                />
              </View>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleSetPassword}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <>
                    <Ionicons name="checkmark-done" size={20} color={colors.onPrimary} />
                    <Text style={styles.primaryBtnText}>
                      {translate("customer.activaterestaurant.activateEnterPortal", language)}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  scrollContent: {
    padding: Spacing.lg,
    alignItems: 'center',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: Spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  heroCard: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.xl,
    width: '100%',
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  heroTitle: {
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  heroSubtitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.xl,
    width: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  cardTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: Spacing.lg,
  },
  fieldLabel: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 6,
    marginTop: Spacing.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.appBackground,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: Spacing.md,
    height: 52,
    marginBottom: Spacing.md,
  },
  input: {
    flex: 1,
    fontSize: Typography.body.fontSize,
    color: colors.textPrimary,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    height: 52,
    borderRadius: Radii.lg,
    marginTop: Spacing.md,
  },
  primaryBtnText: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.dangerSoft,
    padding: Spacing.md,
    borderRadius: Radii.md,
    marginBottom: Spacing.md,
    width: '100%',
  },
  errorText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.danger,
    flex: 1,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSoft,
    padding: Spacing.md,
    borderRadius: Radii.md,
    marginBottom: Spacing.md,
    width: '100%',
  },
  successText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.success,
    flex: 1,
  },
});
