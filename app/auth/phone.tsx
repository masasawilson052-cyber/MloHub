import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authStorage } from '../../lib/authStorage';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../../components/ui';
import { CodeStep } from '../../components/auth/CodeStep';
import { NameStep } from '../../components/auth/NameStep';
import { PhoneNumberStep } from '../../components/auth/PhoneNumberStep';
import { usePhoneSignIn } from '../../components/auth/usePhoneSignIn';
import { WelcomeBack } from '../../components/auth/WelcomeBack';

export default function PhoneSignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ returnTo?: string }>();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { restaurantName, totalItems, estimatedTotalBillTzs, subtotalTzs } = useCart();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const navigateAfterAuth = async () => {
    const rt = params.returnTo;
    if (rt && typeof rt === 'string' && rt.startsWith('/') && !rt.startsWith('//') && !rt.includes('://')) {
      router.replace(rt as any);
      return;
    }
    const pendingOrder = await authStorage.getItem('PENDING_ORDER_TRACKING');
    if (pendingOrder) {
      await authStorage.removeItem('PENDING_ORDER_TRACKING');
      router.replace(`/o/${encodeURIComponent(pendingOrder)}` as any);
      return;
    }
    router.replace('/(tabs)');
  };

  const flow = usePhoneSignIn({ onComplete: () => { void navigateAfterAuth(); } });
  const stepNum = flow.step === 1 ? 1 : flow.step === 2 ? 2 : 3;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (flow.step === 2 ? flow.setStep(1) : router.back())}
          accessibilityRole="button"
          accessibilityLabel={t('commonBack') || 'Back'}
        >
          <Icon name="back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        {flow.step !== 'WELCOME_BACK' ? (
          <Text style={styles.stepLabel}>{t('authStepOf').replace('{step}', String(stepNum))}</Text>
        ) : <View />}
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.inner}>
          {flow.step === 1 ? (
            <PhoneNumberStep
              phoneInput={flow.phoneInput}
              onChangePhone={flow.setPhoneInput}
              onSubmit={() => void flow.sendOtp()}
              isSending={flow.isSending}
              errorMessage={flow.errorMessage}
              onCaptchaToken={flow.setCaptchaToken}
              turnstileResetKey={flow.turnstileResetKey}
            />
          ) : null}

          {flow.step === 2 ? (
            <CodeStep
              e164Phone={flow.e164Phone}
              code={flow.code}
              onChangeCode={flow.handleCodeChange}
              onChangeNumber={() => flow.setStep(1)}
              isVerifying={flow.isVerifying}
              cooldownSeconds={flow.cooldownSeconds}
              errorCode={flow.errorCode}
              errorMessage={flow.errorMessage}
              onResendSms={() => void flow.resendOtp()}
            />
          ) : null}

          {flow.step === 3 ? (
            <NameStep
              fullName={flow.fullName}
              onChangeName={flow.setFullName}
              onContinue={() => void flow.saveName()}
              isSaving={flow.isSavingName}
            />
          ) : null}

          {flow.step === 'WELCOME_BACK' ? (
            <WelcomeBack
              name={flow.welcomeBackName}
              cartRestaurantName={restaurantName}
              cartItemCount={totalItems}
              cartTotalTzs={estimatedTotalBillTzs || subtotalTzs}
              onContinue={navigateAfterAuth}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
    },
    backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    stepLabel: { ...Typography.labelLarge, color: colors.textSecondary },
    spacer: { width: 40 },
    scrollContent: { padding: Spacing.lg, paddingTop: Spacing.xl },
    inner: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  });
