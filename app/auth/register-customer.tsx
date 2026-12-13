import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { usePhoneLoginSwitch } from '../../hooks/usePhoneLoginSwitch';
import { PhoneAuthFlow, PhoneAuthStep } from '../../components/auth/PhoneAuthFlow';
import { Button } from '../../components/ui/Button';
import { translate } from '../../i18n/translate';

export default function RegisterCustomerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ returnTo?: string; step?: string; phone?: string }>();
  const { language, setLanguage, t } = useLanguage();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;
  const { phoneLoginEnabled, loading: switchLoading } = usePhoneLoginSwitch();
  const styles = useThemedStyles(createStyles);

  const initialStep: PhoneAuthStep =
    params.step === '2' ? 2 : params.step === '3' ? 3 : 1;

  const navigateAfterAuth = () => {
    const rt = params.returnTo;
    if (rt && typeof rt === 'string' && rt.startsWith('/') && !rt.startsWith('//') && !rt.includes('://')) {
      router.replace(rt as any);
      return;
    }
    router.replace('/(tabs)');
  };

  const goToEmailSignIn = () => {
    const rt = params.returnTo ? `&returnTo=${encodeURIComponent(String(params.returnTo))}` : '';
    router.push(`/auth/login?mode=email${rt}` as any);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <TouchableOpacity accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          style={styles.backBtn}
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.brandTitle}>{translate("common.ui.mlohub")}</Text>
        <TouchableOpacity
          onPress={() => setLanguage(language === 'sw' ? 'en' : 'sw')}
          style={styles.langBtn}
          accessibilityRole="button"
          accessibilityLabel={t('changeLanguage')}
        >
          <Ionicons name="globe-outline" size={16} color={colors.text} />
          <Text style={styles.langBtnText}>{translate("customer.registercustomer.en", language)}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isLargeScreen && styles.largeScreen]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          {switchLoading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : phoneLoginEnabled ? (
            <PhoneAuthFlow
              mode="signin"
              initialStep={initialStep}
              initialPhone={typeof params.phone === 'string' ? params.phone : ''}
              onSuccess={navigateAfterAuth}
              onUseEmail={goToEmailSignIn}
              showEmailFallback
            />
          ) : (
            <View style={styles.fallbackWrap}>
              <View style={styles.iconCircle}>
                <Ionicons name="mail-outline" size={26} color={colors.primary} />
              </View>
              <Text style={styles.fallbackTitle}>{t('authSignInWithEmail')}</Text>
              <Button
                title={t('authSignInWithEmail')}
                onPress={goToEmailSignIn}
                size="lg"
                fullWidth
              />
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandTitle: {
      ...Typography.H3,
      color: colors.text,
    },
    langBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceMuted,
    },
    langBtnText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    scrollContent: {
      flexGrow: 1,
      padding: Spacing.md,
      justifyContent: 'center',
    },
    largeScreen: {
      maxWidth: 480,
      width: '100%',
      alignSelf: 'center',
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      padding: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      ...Shadows.md,
    },
    loadingWrap: {
      paddingVertical: Spacing.xxl,
      alignItems: 'center',
    },
    fallbackWrap: {
      alignItems: 'center',
      gap: Spacing.md,
      paddingVertical: Spacing.md,
    },
    iconCircle: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fallbackTitle: {
      ...Typography.H3,
      color: colors.text,
      textAlign: 'center',
    },
  });
