import type { ConfigContext, ExpoConfig } from 'expo/config';
import appJson from './app.json';

export type NativeBuildVariant = 'customer' | 'partner';

const EAS_PROJECT_ID = '3a4da51d-efd1-4ace-b463-419431f867a5';

export function resolveBuildVariant(env: Record<string, string | undefined> = process.env): NativeBuildVariant {
  const raw = (env.APP_VARIANT || env.EXPO_PUBLIC_APP_VARIANT || 'customer').trim().toLowerCase();
  return raw === 'partner' ? 'partner' : 'customer';
}

export function resolveWebHost(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.EXPO_PUBLIC_WEB_HOST || env.WEB_HOST || 'mlohub--staging.expo.app').trim();
  return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function buildExpoConfig(
  env: Record<string, string | undefined> = process.env,
  baseConfig?: Partial<ExpoConfig>
): ExpoConfig {
  const variant = resolveBuildVariant(env);
  const webHost = resolveWebHost(env);
  const isPartner = variant === 'partner';

  // Only a native build that names its variant (EAS profiles set APP_VARIANT) is bundled as
  // customer or partner. Web exports set nothing and stay 'unified', so /restaurant-portal and
  // /admin keep working on the website.
  if (env.APP_VARIANT && !env.EXPO_PUBLIC_APP_VARIANT) {
    env.EXPO_PUBLIC_APP_VARIANT = variant;
  }

  const base = { ...(appJson.expo as unknown as ExpoConfig), ...(baseConfig || {}) };
  const channel =
    (env.EAS_BUILD_PROFILE || '').includes('production') || env.EXPO_PUBLIC_APP_ENV === 'production'
      ? 'production'
      : 'preview';

  const sentryOrg = (env.SENTRY_ORG || 'mlohub').trim();
  const sentryProject = (env.SENTRY_PROJECT || 'mlohub-app').trim();

  const existingPlugins = Array.isArray(base.plugins) ? base.plugins : [];
  const filteredPlugins = existingPlugins.filter((p) => {
    const name = Array.isArray(p) ? p[0] : p;
    return (
      name !== '@sentry/react-native' &&
      name !== '@sentry/react-native/expo' &&
      name !== 'expo-build-properties' &&
      name !== 'expo-splash-screen' &&
      name !== 'expo-notifications'
    );
  });

  const splashPlugin: NonNullable<ExpoConfig['plugins']>[number] = [
    'expo-splash-screen',
    isPartner
      ? {
          image: './assets/brand/v2/splash/splash-icon-dark.png',
          backgroundColor: '#14110F',
          imageWidth: 200,
          resizeMode: 'contain',
        }
      : {
          image: './assets/brand/v2/splash/splash-icon-light.png',
          backgroundColor: '#FF5A1F',
          imageWidth: 200,
          resizeMode: 'contain',
          dark: {
            image: './assets/brand/v2/splash/splash-icon-dark.png',
            backgroundColor: '#0F0F10',
          },
        },
  ];

  const notificationsPlugin: NonNullable<ExpoConfig['plugins']>[number] = [
    'expo-notifications',
    {
      icon: './assets/brand/v2/notification/notification-icon.png',
      color: '#FF5A1F',
      sounds: ['./assets/sounds/new-order-chime.wav'],
    },
  ];

  const plugins: ExpoConfig['plugins'] = [
    ...filteredPlugins,
    splashPlugin,
    notificationsPlugin,
    'expo-localization',
    'expo-web-browser',
    [
      'expo-build-properties',
      {
        android: {
          compileSdkVersion: 36,
          targetSdkVersion: 36,
        },
      },
    ],
    [
      '@sentry/react-native/expo',
      {
        organization: sentryOrg,
        project: sentryProject,
        url: 'https://sentry.io/',
      },
    ],
  ];

  return {
    ...base,
    name: isPartner ? 'MloHub Partner' : 'MloHub',
    slug: 'mlohub',
    scheme: isPartner ? 'mlohub-partner' : 'mlohub',
    icon: `./assets/brand/v2/${variant}/ios/icon-1024.png`,
    runtimeVersion: {
      policy: 'appVersion',
    },
    updates: {
      url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
      fallbackToCacheTimeout: 0,
      requestHeaders: {
        'expo-channel-name': channel,
      },
    },
    ios: {
      ...(base.ios || {}),
      supportsTablet: true,
      icon: `./assets/brand/v2/${variant}/ios/icon-1024.png`,
      bundleIdentifier: isPartner ? 'com.mlohub.partner' : 'com.mlohub.app',
    },
    android: {
      ...(base.android || {}),
      package: isPartner ? 'com.mlohub.partner' : 'com.mlohub.app',
      blockedPermissions: [
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        'android.permission.READ_SMS',
        'android.permission.RECEIVE_SMS',
        'android.permission.SEND_SMS',
        'android.permission.READ_CONTACTS',
        'android.permission.WRITE_CONTACTS',
        'android.permission.RECORD_AUDIO',
      ],
      ...(env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY
        ? { config: { googleMaps: { apiKey: env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY } } }
        : {}),
      adaptiveIcon: {
        foregroundImage: `./assets/brand/v2/${variant}/android/adaptive-foreground.png`,
        backgroundImage: `./assets/brand/v2/${variant}/android/adaptive-background.png`,
        monochromeImage: `./assets/brand/v2/${variant}/android/adaptive-monochrome.png`,
        backgroundColor: isPartner ? '#14110F' : '#FF5A1F',
      },
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: isPartner
            ? [{ scheme: 'https', host: webHost, pathPrefix: '/partner/' }]
            : [
                { scheme: 'https', host: webHost, pathPrefix: '/o/' },
                { scheme: 'https', host: webHost, pathPrefix: '/restaurant/' },
              ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    plugins,
    extra: {
      ...(base.extra || {}),
      appVariant: variant,
      webHost,
      eas: {
        projectId: EAS_PROJECT_ID,
      },
    },
  };
}

export default ({ config }: ConfigContext): ExpoConfig => buildExpoConfig(process.env, config);
