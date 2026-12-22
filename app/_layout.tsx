import '../lib/alertPolyfill';
import { Stack, useRouter, useSegments, useNavigationContainerRef, usePathname } from 'expo-router';
import {
  initMonitoring,
  registerNavigationContainer,
  setMonitoringTags,
  setMonitoringUser,
  wrapRootComponent,
} from '../lib/monitoring';
import { createRouteErrorBoundary } from '../components/errors/AppErrorBoundary';
import { useLanguage } from '../context/LanguageContext';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { MLOHUB_FONT_ASSETS } from '../lib/loadFonts';
import { FontFamilies } from '../theme/fonts';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { extractReferralCodeFromUrl } from '../utils/referralDeepLink';
import { savePendingReferralCode } from '../utils/referralPendingCode';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { LanguageProvider } from '../context/LanguageContext';
import { ToastProvider, useToast } from '../context/ToastContext';
import { ConnectionNotice } from '../components/ConnectionNotice';
import { EnvironmentBanner } from '../components/common/EnvironmentBanner';
import { handleAndroidBackAction } from '../lib/androidBackHandler';

import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { getAppPlatformVariant } from '../lib/appVariant';
import { resolveVariantRouteRedirect } from '../lib/variantRouteGuard';
import { PushNotificationService } from '../services/pushNotifications.service';
import { NotificationRootHost } from '../components/notifications/NotificationRootHost';
import { PwaService } from '../services/pwa.service';
import { analytics, initAnalyticsLifecycle, setAnalyticsContext } from '../services/analytics';
import { initWebVitals } from '../lib/webVitals';
import { refreshFeatureFlags } from '../lib/featureFlags';
import { checkAndDownloadOtaUpdate } from '../lib/otaUpdates';
import { AppVersionGateHost } from '../components/common/AppVersionGateHost';
import { FirstOpenLanguagePicker } from '../components/common/FirstOpenLanguagePicker';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { syncServerClock } from '../utils/eatTime';
import { hydrateSwahiliTimePreference } from '../hooks/useSwahiliTimePreference';

if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {
    // Ignore if splash screen was already prevented or unavailable
  });
}

if (Platform.OS !== 'web') {
  initMonitoring({ app_variant: getAppPlatformVariant() });
}

export const ErrorBoundary = createRouteErrorBoundary('root');

function RootNavigationLayout() {
  const router = useRouter();
  const segments = useSegments();
  const pathname = usePathname();
  const navRef = useNavigationContainerRef();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const lastHomeBackMsRef = useRef<number | null>(null);
  const { isOnline } = useNetworkStatus();
  const isReady = true;
  const { isAuthLoading, isAuthenticated, currentRole, activeWorkspace, user } = useAuth();
  const { isDark, resolvedMode, isThemeHydrated, colors } = useTheme();
  const [fontsLoaded, fontError] = useFonts(Platform.OS === 'web' ? {} : MLOHUB_FONT_ASSETS);
  const _fontsReady = fontsLoaded || Boolean(fontError);
  const [splashFallbackReady, setSplashFallbackReady] = useState(Platform.OS === 'web');
  const [deferredUiReady, setDeferredUiReady] = useState(Platform.OS !== 'web');

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 16);
      raf(() => {
        document.getElementById('mlohub-static-shell')?.remove();
      });
    }

    let stopAnalytics: (() => void) | undefined;
    let cleanupPush: (() => void) | undefined;
    let appStateSub: { remove: () => void } | undefined;
    let linkSub: { remove: () => void } | undefined;

    const runDeferredInit = () => {
      setDeferredUiReady(true);
      if (Platform.OS === 'web') {
        initMonitoring({ app_variant: getAppPlatformVariant() });
      }
      PwaService.init();
      stopAnalytics = initAnalyticsLifecycle();
      initWebVitals();
      void refreshFeatureFlags();
      void checkAndDownloadOtaUpdate();
      analytics.track('app_open');
      void hydrateSwahiliTimePreference();
      void PushNotificationService.setupNotificationChannels();
      cleanupPush = PushNotificationService.initNotificationListeners();

      const refreshClock = () => {
        if (!isSupabaseConfigured() || !supabase) return;
        void syncServerClock(async () => {
          const { data } = await supabase.rpc('get_server_time');
          return typeof data === 'string' ? data : null;
        }).catch(() => {});
      };
      refreshClock();
      appStateSub = AppState.addEventListener('change', (state) => {
        if (state === 'active') refreshClock();
      });

      const captureRefUrl = (url: string | null | undefined) => {
        const code = extractReferralCodeFromUrl(url);
        if (code) void savePendingReferralCode(code);
      };
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        captureRefUrl(window.location.href);
      } else {
        void Linking.getInitialURL().then(captureRefUrl).catch(() => {});
      }
      linkSub = Linking.addEventListener('url', (ev) => captureRefUrl(ev.url));
    };

    let idleHandle: any;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      idleHandle = setTimeout(runDeferredInit, 4500);
    } else {
      runDeferredInit();
    }

    return () => {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && idleHandle != null) {
        const cancelRic = (window as any).cancelIdleCallback;
        if (typeof cancelRic === 'function') cancelRic(idleHandle);
        else clearTimeout(idleHandle);
      }
      stopAnalytics?.();
      cleanupPush?.();
      appStateSub?.remove();
      linkSub?.remove();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const isHomeTab = pathname === '/' || pathname === '/(tabs)' || pathname === '/index';
      const res = handleAndroidBackAction({
        isHomeTab: isHomeTab && !router.canGoBack(),
        lastHomeBackMs: lastHomeBackMsRef.current,
        nowMs: Date.now(),
        onPromptExitAgain: () => {
          showToast({ type: 'info', message: t('common.androidBack.pressAgainToExit') });
        },
        onExit: () => {
          BackHandler.exitApp();
        },
      });
      lastHomeBackMsRef.current = res.nextLastHomeBackMs;
      return res.handled;
    });
    return () => sub.remove();
  }, [pathname, router, showToast, t]);

  useEffect(() => {
    if (navRef) registerNavigationContainer(navRef);
  }, [navRef]);

  useEffect(() => {
    setMonitoringTags({
      app_variant: getAppPlatformVariant(),
      route: pathname || '/',
      language,
      network_type: isOnline ? 'online' : 'offline',
    });
    setAnalyticsContext({
      route: pathname || '/',
      lang: language,
      network: isOnline ? 'online' : 'offline',
    });
  }, [pathname, language, isOnline]);

  useEffect(() => {
    if (isAuthenticated && user?.id) {
      void setMonitoringUser(user.id);
      void PushNotificationService.registerIfGrantedOnStartOrSignIn();
    } else {
      void setMonitoringUser(null);
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (isThemeHydrated) {
      setSplashFallbackReady(true);
      SplashScreen.hideAsync().catch(() => {});
      return;
    }
    const timer = setTimeout(() => {
      setSplashFallbackReady(true);
      SplashScreen.hideAsync().catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [isThemeHydrated]);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.theme = resolvedMode === 'DARK' ? 'dark' : 'light';
      root.style.colorScheme = resolvedMode === 'DARK' ? 'dark' : 'light';
      root.style.backgroundColor = colors.appBackground;
      if (document.body) {
        document.body.style.backgroundColor = colors.appBackground;
        document.body.style.color = colors.textPrimary;
        document.body.style.fontFamily = FontFamilies.regular;
      }
    }
  }, [resolvedMode, colors, fontsLoaded]);

  useEffect(() => {
    if (!isReady || isAuthLoading || (!isThemeHydrated && !splashFallbackReady)) return;

    const variant = getAppPlatformVariant();
    const variantRedirect = resolveVariantRouteRedirect(variant, segments);
    if (variantRedirect) {
      router.replace(variantRedirect as any);
      return;
    }
    const inOnboarding = segments[0] === 'onboarding';
    const inAuth = segments[0] === 'auth';
    // Recovery and activation links must survive onboarding and signed-in redirects.
    if (inAuth && ((segments as readonly string[])[1] === 'reset-password' || (segments as readonly string[])[1] === 'activate-restaurant')) return;
    // These screens manage their own success/error navigation; do not interrupt
    // admin login or a restaurant application when auth state changes.
    if (inAuth && ['login', 'register-restaurant'].includes((segments as readonly string[])[1])) return;
    const inRestaurantPortal = segments[0] === 'restaurant-portal';

    if (variant === 'partner') {
      if (!isAuthenticated && !inAuth && segments[0] !== 'partner' && !inRestaurantPortal) {
        router.replace('/auth/login?type=restaurant');
        return;
      }
      if (isAuthenticated && inAuth) {
        router.replace('/partner');
        return;
      }
      return;
    }

    if (variant === 'admin') {
      if (!isAuthenticated && !inAuth && segments[0] !== 'admin') {
        router.replace('/auth/login?type=admin');
        return;
      }
      if (isAuthenticated && inAuth) {
        router.replace('/admin');
        return;
      }
      return;
    }

    if (isAuthenticated) {
      if (variant === 'customer') {
        if (inAuth) {
          router.replace('/(tabs)');
        }
        return;
      }

      // Respect active workspace: if owner switched to customer workspace, allow customer tabs
      if (activeWorkspace === 'RESTAURANT_OWNER' && inAuth) {
        router.replace('/restaurant-portal');
        return;
      }

      if ((activeWorkspace === 'CUSTOMER' || !activeWorkspace) && inAuth) {
        router.replace('/(tabs)');
        return;
      }
    } else {
      // Unauthenticated users can freely browse Customer Discovery and public tabs
      // Protect partner portals and admin consoles
      const inAdmin = segments[0] === 'admin';
      if (inRestaurantPortal) {
        router.replace('/auth/login?type=restaurant');
        return;
      }
      if (inAdmin) {
        router.replace('/auth/login?type=admin');
        return;
      }
    }
  }, [isReady, isAuthLoading, isThemeHydrated, splashFallbackReady, isAuthenticated, currentRole, activeWorkspace, user, segments]);

  if (Platform.OS !== 'web' && !isThemeHydrated && !splashFallbackReady) {
    return null;
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {deferredUiReady ? <ConnectionNotice /> : null}
      {deferredUiReady ? <AppVersionGateHost /> : null}
      {deferredUiReady ? <FirstOpenLanguagePicker /> : null}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.appBackground },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen
          name="onboarding"
          options={{
            headerShown: false,
            animation: 'fade',
          }}
        />
        <Stack.Screen
          name="restaurant-portal/index"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="admin/index"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="notifications/index"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="notifications/settings"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="restaurant/[id]"
          options={{
            presentation: 'modal',
            headerShown: false,
          }}
        />
      </Stack>
      <NotificationRootHost />
    </>
  );
}

function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      {Platform.OS === 'web' && (
        <style
          // @ts-ignore
          dangerouslySetInnerHTML={{
            __html: `
              html, body, #root { transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease; }
              html[data-theme="dark"] { color-scheme: dark; background-color: #101112; scrollbar-color: #303236 #101112; }
              html[data-theme="light"] { color-scheme: light; background-color: #F7F7F5; scrollbar-color: #D6D9D5 #F7F7F5; }
              input::-ms-reveal, input::-ms-clear { display: none !important; }
              input:focus-visible, textarea:focus-visible, button:focus-visible, [tabindex]:focus-visible { outline: 2px solid #FF5A1F !important; outline-offset: 1px !important; }
            `,
          }}
        />
      )}
      <ThemeProvider>
        <AuthProvider>
          <LanguageProvider>
            <ToastProvider>
              <EnvironmentBanner />
              <RootNavigationLayout />
            </ToastProvider>
          </LanguageProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default wrapRootComponent(RootLayout);
