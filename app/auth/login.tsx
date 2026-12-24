import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';

import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { UserRole, hasAdminAccess } from '../../types/auth';
import { ApplicationRepository } from '../../repositories/applications.repository';
import { getAppPlatformVariant } from '../../lib/appVariant';
import { authStorage } from '../../lib/authStorage';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { usePhoneLoginSwitch } from '../../hooks/usePhoneLoginSwitch';
import { PhoneAuthFlow } from '../../components/auth/PhoneAuthFlow';
import { EmailPasswordLoginCard } from '../../components/auth/EmailPasswordLoginCard';
import { LinkPhoneModal } from '../../components/auth/LinkPhoneModal';
import { translate } from '../../i18n/translate';
import { MloHubLogo } from '../../components/brand/MloHubLogo';
import { Icon, resolveIconName } from '../../components/ui/Icon';

const LINK_PHONE_PROMPTED_KEY = 'MLOHUB_LINK_PHONE_PROMPTED';

export default function LoginScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string; returnTo?: string; mode?: string; staff?: string }>();
  const { language, t } = useLanguage();
  const { login, logout, switchWorkspace } = useAuth();
  const { phoneLoginEnabled } = usePhoneLoginSwitch();

  const appVariant = getAppPlatformVariant();
  const isAdminLogin = appVariant === 'admin' || params.type === 'admin';
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [isRestaurantLogin, setIsRestaurantLogin] = useState(
    appVariant === 'partner' || params.type === 'restaurant'
  );
  const [forceEmailMode, setForceEmailMode] = useState(params.mode === 'email');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showLinkPhoneModal, setShowLinkPhoneModal] = useState(false);
  const [pendingRouteAfterLink, setPendingRouteAfterLink] = useState<string | null>(null);

  useEffect(() => {
    setIsRestaurantLogin(appVariant === 'partner' || params.type === 'restaurant');
  }, [appVariant, params.type]);

  useEffect(() => {
    if (params.mode === 'email') setForceEmailMode(true);
  }, [params.mode]);

  useEffect(() => {
    if (
      appVariant === 'customer' &&
      params.staff !== '1' &&
      params.type !== 'admin' &&
      params.type !== 'restaurant'
    ) {
      const target = params.returnTo
        ? `/auth/phone?returnTo=${encodeURIComponent(params.returnTo)}`
        : '/auth/phone';
      router.replace(target as any);
    }
  }, [appVariant, params.staff, params.type, params.returnTo, router]);

  const isCustomerLogin = !isAdminLogin && !isRestaurantLogin;
  const showPhoneFirst = isCustomerLogin && phoneLoginEnabled && !forceEmailMode;

  const resolveCustomerDestination = async (): Promise<string> => {
    const rt = params.returnTo;
    if (rt && typeof rt === 'string' && rt.startsWith('/') && !rt.startsWith('//') && !rt.includes('://')) {
      return rt;
    }
    const pendingOrder = await authStorage.getItem('PENDING_ORDER_TRACKING');
    if (pendingOrder) {
      await authStorage.removeItem('PENDING_ORDER_TRACKING');
      return `/o/${encodeURIComponent(pendingOrder)}`;
    }
    return '/(tabs)';
  };

  const handlePhoneSuccess = async () => {
    const dest = await resolveCustomerDestination();
    router.replace(dest as any);
  };

  const handleLogin = async () => {
    setErrorMsg(null);
    if (!emailOrPhone.trim()) {
      setErrorMsg(
        translate("customer.forgotpassword.pleaseEnterYourEmail", language)
      );
      return;
    }
    if (!password) {
      setErrorMsg(
        translate("customer.login.pleaseEnterYourPassword", language)
      );
      return;
    }

    setLoading(true);
    try {
      const res = await login({
        emailOrPhone: emailOrPhone.trim(),
        password,
        rememberMe: true,
      });

      if (isAdminLogin && !hasAdminAccess(res.user)) {
        await logout();
        throw new Error('This account does not have administrator access. Use an authorized administrator account.');
      }
      if (params.returnTo === 'restaurant-registration' && !isAdminLogin) {
        router.replace('/auth/register-restaurant');
        return;
      }

      const role = res.user.activeRole || res.user.role;
      const hasRestaurantAccess =
        role === UserRole.RESTAURANT_OWNER ||
        role === UserRole.RESTAURANT_STAFF ||
        (res.user as any)?.accountType === 'RESTAURANT' ||
        (res.memberships && res.memberships.length > 0) ||
        Boolean(res.activeRestaurant) ||
        (Array.isArray(res.user?.roles) &&
          (res.user.roles.includes(UserRole.RESTAURANT_OWNER) ||
            res.user.roles.includes(UserRole.RESTAURANT_STAFF)));

      if (appVariant === 'partner') {
        if (hasRestaurantAccess && switchWorkspace) {
          const restId = res.activeRestaurant?.id || res.memberships?.[0]?.restaurantId || (res.user as any)?.activeRestaurantId;
          try { await switchWorkspace('RESTAURANT_OWNER', restId); } catch {}
        }
        router.replace('/restaurant-portal');
        return;
      }

      if (hasAdminAccess(res.user)) {
        router.replace('/admin');
        return;
      }
      if (isRestaurantLogin || hasRestaurantAccess) {
        if (hasRestaurantAccess && switchWorkspace) {
          const restId = res.activeRestaurant?.id || res.memberships?.[0]?.restaurantId || (res.user as any)?.activeRestaurantId;
          try { await switchWorkspace('RESTAURANT_OWNER', restId); } catch {}
        }
        router.replace('/restaurant-portal');
        return;
      }

      // Check active restaurant applications for unified customer/applicant login
      try {
        const myApps = await ApplicationRepository.listMine(res.user.email);
        const activeApp = myApps.find(
          (a) =>
            a.status === 'PENDING' ||
            a.status === 'SUBMITTED' ||
            a.status === 'UNDER_REVIEW' ||
            a.status === 'CHANGES_REQUESTED' ||
            Boolean(a.notes?.includes('[CHANGES_REQUESTED]'))
        );
        if (activeApp) {
          router.replace('/restaurant-portal');
          return;
        }
      } catch {}

      const dest = await resolveCustomerDestination();

      // Existing email customer without a verified phone: ask once to add & verify phone
      if (phoneLoginEnabled && !(res.user as any)?.isPhoneVerified) {
        const alreadyPrompted = await authStorage.getItem(`${LINK_PHONE_PROMPTED_KEY}:${res.user.id}`);
        if (!alreadyPrompted) {
          await authStorage.setItem(`${LINK_PHONE_PROMPTED_KEY}:${res.user.id}`, '1');
          setPendingRouteAfterLink(dest);
          setShowLinkPhoneModal(true);
          return;
        }
      }

      router.replace(dest as any);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        {router.canGoBack() ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="back" size={22} color={colors.text} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 40 }} />
        )}
        <Text style={styles.headerTitle}>
          {isAdminLogin
            ? 'Administrator Sign In'
            : isRestaurantLogin
            ? 'Restaurant Partner Login'
            : translate("customer.login.customerSignIn", language)}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isLargeScreen && styles.largeScreenContent]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandContainer}>
          <MloHubLogo variant="app-icon" height={56} style={styles.logoSquircle} />
          <Text style={styles.welcomeHeading}>
            {translate("customer.login.welcomeBack", language)}
          </Text>
        </View>

        {errorMsg && (
          <View style={styles.errorBox}>
            <Icon name="error" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        {isCustomerLogin && !phoneLoginEnabled && (
          <View
            style={[
              styles.errorBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Icon name="info" size={18} color={colors.primary} />
            <Text style={[styles.errorText, { color: colors.textSecondary }]}>
              {t('common.auth.phoneLoginUnavailableNotice')}
            </Text>
          </View>
        )}

        {showPhoneFirst ? (
          <View style={styles.phoneCard}>
            <PhoneAuthFlow
              mode="signin"
              onSuccess={handlePhoneSuccess}
              onUseEmail={() => setForceEmailMode(true)}
              showEmailFallback
            />
          </View>
        ) : (
          <EmailPasswordLoginCard
            isAdminLogin={isAdminLogin}
            isRestaurantLogin={isRestaurantLogin}
            emailOrPhone={emailOrPhone}
            password={password}
            onChangeEmailOrPhone={setEmailOrPhone}
            onChangePassword={setPassword}
            onSubmit={handleLogin}
            loading={loading}
            onUsePhoneInstead={isCustomerLogin && phoneLoginEnabled ? () => setForceEmailMode(false) : undefined}
          />
        )}

        {isCustomerLogin && (
          <TouchableOpacity
            style={styles.guestBtn}
            onPress={() => router.replace('/(tabs)')}
            activeOpacity={0.85}
          >
            <Icon name="compass" size={18} color={colors.textSecondary} />
            <Text style={styles.guestBtnText}>{t('authExploreAsGuest')}</Text>
          </TouchableOpacity>
        )}

        {appVariant === 'unified' && !isAdminLogin && (
          <TouchableOpacity
            style={styles.switchPortalBtn}
            onPress={() => {
              const nextIsRest = !isRestaurantLogin;
              setIsRestaurantLogin(nextIsRest);
              router.setParams({ type: nextIsRest ? 'customer' : 'restaurant' });
            }}
          >
            <Icon
              name={resolveIconName(String(isRestaurantLogin ? 'person-outline' : 'restaurant-outline'))}
              size={16}
              color={colors.primary}
            />
            <Text style={styles.switchPortalText}>
              {isRestaurantLogin
                ? translate("customer.login.lookingForMealsCustomer", language)
                : translate("customer.login.restaurantPartnerSignIn", language)}
            </Text>
          </TouchableOpacity>
        )}

        {(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test')
          ? (() => {
              const DemoAccountsQuickFill = require('../../demo/DemoAccountsQuickFill').default;
              return (
                <DemoAccountsQuickFill
                  colors={colors}
                  onSelectAccount={(email: string, pwd: string) => {
                    setForceEmailMode(true);
                    setEmailOrPhone(email);
                    setPassword(pwd);
                  }}
                />
              );
            })()
          : null}
      </ScrollView>

      <LinkPhoneModal
        visible={showLinkPhoneModal}
        allowSkip
        onSuccess={() => {
          setShowLinkPhoneModal(false);
          router.replace((pendingRouteAfterLink || '/(tabs)') as any);
        }}
        onDismiss={() => {
          setShowLinkPhoneModal(false);
          router.replace((pendingRouteAfterLink || '/(tabs)') as any);
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    topBar: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
      borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface,
    },
    backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { ...Typography.H3, color: colors.text },
    scrollContent: { padding: Spacing.md, gap: Spacing.md, flexGrow: 1 },
    largeScreenContent: { maxWidth: 480, width: '100%', alignSelf: 'center', paddingVertical: Spacing.xl },
    brandContainer: { alignItems: 'center', gap: Spacing.xs, marginVertical: Spacing.xs },
    logoSquircle: { width: 56, height: 56, borderRadius: Radii.lg },
    welcomeHeading: { ...Typography.H2, color: colors.text },
    errorBox: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
      backgroundColor: colors.dangerSoft, padding: Spacing.sm, borderRadius: Radii.md,
    },
    errorText: { ...Typography.caption, color: colors.danger, flex: 1 },
    phoneCard: {
      backgroundColor: colors.surface, borderRadius: Radii.xl, padding: Spacing.lg,
      borderWidth: 1, borderColor: colors.border, ...Shadows.md,
    },
    guestBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: Spacing.sm },
    guestBtnText: { ...Typography.body, fontWeight: '600', color: colors.textSecondary },
    switchPortalBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: Spacing.sm },
    switchPortalText: { ...Typography.caption, fontWeight: '700', color: colors.primary },
  });
