import { scrubPii, scrubSentryBreadcrumb, scrubSentryEvent, scrubUnknownPii } from '../utils/scrubPii';
import { getBuildInfo } from './buildInfo';

function getDefaultAppVariant(): string {
  try {
    return (require('./appVariant') as { getAppPlatformVariant: () => string }).getAppPlatformVariant();
  } catch {
    return 'customer';
  }
}

export interface MonitoringTags {
  app_variant?: string;
  route?: string;
  language?: string;
  network_type?: string;
}

type SentryLike = {
  init: (opts: Record<string, unknown>) => void;
  wrap: <T>(component: T) => T;
  captureException: (err: unknown, context?: Record<string, unknown>) => string | undefined;
  captureMessage: (msg: string, context?: Record<string, unknown> | string) => string | undefined;
  addBreadcrumb: (breadcrumb: Record<string, unknown>) => void;
  setTag: (key: string, value: string) => void;
  setTags: (tags: Record<string, string>) => void;
  setUser: (user: { id: string } | null) => void;
  reactNavigationIntegration?: (opts?: Record<string, unknown>) => {
    registerNavigationContainer?: (ref: unknown) => void;
  };
};

let initialized = false;
let enabled = false;
let cachedNavIntegration: { registerNavigationContainer?: (ref: unknown) => void } | null = null;
let cachedSentrySdk: SentryLike | null = null;

function isBrowserWeb(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function getSentrySdk(): SentryLike | null {
  if (cachedSentrySdk) return cachedSentrySdk;
  if (isBrowserWeb()) return null;
  try {
    // Lazy require avoids crashing Node/tsx unit-test runs that do not load react-native.
    cachedSentrySdk = require('@sentry/react-native') as SentryLike;
    return cachedSentrySdk;
  } catch {
    return null;
  }
}

async function loadSentrySdkAsync(): Promise<SentryLike | null> {
  if (cachedSentrySdk) return cachedSentrySdk;
  try {
    const mod = await import('@sentry/react-native');
    cachedSentrySdk = mod as unknown as SentryLike;
    return cachedSentrySdk;
  } catch {
    return null;
  }
}

export function getMonitoringEnvironment(): string {
  const raw = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  if (raw) return raw;
  return process.env.NODE_ENV === 'production' ? 'production' : 'development';
}

export function getTracesSampleRate(env = getMonitoringEnvironment()): number {
  if (env === 'production') return 0.1;
  if (env === 'staging') return 1.0;
  return 0;
}

export function sanitizeSentryEvent<T extends Record<string, any>>(event: T): T {
  return scrubSentryEvent(event);
}

export function sanitizeSentryBreadcrumb<T extends Record<string, any>>(breadcrumb: T): T {
  return scrubSentryBreadcrumb(breadcrumb);
}

export function createMonitoringOptions(dsn: string) {
  const env = getMonitoringEnvironment();
  const build = getBuildInfo();
  const release = process.env.EXPO_PUBLIC_BUILD_COMMIT || build.commit || 'dev';
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: env,
    release,
    tracesSampleRate: getTracesSampleRate(env),
    sendDefaultPii: false,
    attachStacktrace: true,
    beforeSend: (event: Record<string, any>) => sanitizeSentryEvent(event),
    beforeBreadcrumb: (breadcrumb: Record<string, any>) => sanitizeSentryBreadcrumb(breadcrumb),
  };
}

export function initMonitoring(initialTags?: MonitoringTags): boolean {
  if (initialized) return enabled;
  initialized = true;

  const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN || '').trim();
  if (!dsn) {
    enabled = false;
    return false;
  }

  const setupWithSdk = (sdk: SentryLike | null): boolean => {
    if (!sdk || typeof sdk.init !== 'function') {
      enabled = false;
      return false;
    }
    const opts = createMonitoringOptions(dsn);
    const integrations: unknown[] = [];
    if (typeof sdk.reactNavigationIntegration === 'function') {
      cachedNavIntegration = sdk.reactNavigationIntegration({
        enableTimeToInitialDisplay: true,
      });
      integrations.push(cachedNavIntegration);
    }
    sdk.init({
      ...opts,
      integrations,
    });
    sdk.setTags({
      app_variant: initialTags?.app_variant || getDefaultAppVariant(),
      route: initialTags?.route || '/',
      language: initialTags?.language || 'en',
      network_type: initialTags?.network_type || 'unknown',
    });
    enabled = true;
    return true;
  };

  if (isBrowserWeb()) {
    // Defer heavy Sentry web SDK (replay/feedback) until after initial paint
    const schedule =
      typeof (window as unknown as { requestIdleCallback?: (_fn: () => void) => void }).requestIdleCallback === 'function'
        ? (fn: () => void) => (window as unknown as { requestIdleCallback: (_f: () => void) => void }).requestIdleCallback(fn)
        : (fn: () => void) => setTimeout(fn, 1500);
    schedule(() => {
      void loadSentrySdkAsync().then(setupWithSdk);
    });
    return true;
  }

  return setupWithSdk(getSentrySdk());
}

export function isMonitoringEnabled(): boolean {
  return enabled;
}

export function registerNavigationContainer(ref: unknown): void {
  if (!enabled || !cachedNavIntegration?.registerNavigationContainer) return;
  try {
    cachedNavIntegration.registerNavigationContainer(ref);
  } catch {
    // Ignore navigation registration errors
  }
}

export function wrapRootComponent<T>(component: T): T {
  if (isBrowserWeb()) return component;
  const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN || '').trim();
  if (!dsn) return component;
  const sdk = getSentrySdk();
  if (!sdk || typeof sdk.wrap !== 'function') return component;
  try {
    return sdk.wrap(component);
  } catch {
    return component;
  }
}

export function setMonitoringTags(tags: MonitoringTags): void {
  if (!enabled) return;
  const sdk = getSentrySdk();
  if (!sdk) return;
  const clean: Record<string, string> = {};
  if (tags.app_variant) clean.app_variant = tags.app_variant;
  if (tags.route) clean.route = tags.route.split('?')[0].slice(0, 120);
  if (tags.language) clean.language = tags.language;
  if (tags.network_type) clean.network_type = tags.network_type;
  if (Object.keys(clean).length > 0) {
    sdk.setTags(clean);
  }
}

export async function hashUserIdForMonitoring(userId: string): Promise<string> {
  try {
    const Crypto = require('expo-crypto') as {
      digestStringAsync: (alg: string, data: string) => Promise<string>;
    };
    if (Crypto && typeof Crypto.digestStringAsync === 'function') {
      return await Crypto.digestStringAsync('SHA-256', userId);
    }
  } catch {
    // Fallback to Web Crypto if available
  }
  try {
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback deterministic non-reversible hash
  }
  let h = 2166136261;
  for (let i = 0; i < userId.length; i += 1) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `u_${(h >>> 0).toString(16)}`;
}

export async function setMonitoringUser(userId: string | null | undefined): Promise<void> {
  if (!enabled) return;
  const sdk = getSentrySdk();
  if (!sdk) return;
  if (!userId) {
    sdk.setUser(null);
    return;
  }
  const hashed = await hashUserIdForMonitoring(userId);
  sdk.setUser({ id: hashed });
}

export function addMonitoringBreadcrumb(
  message: string,
  category = 'app',
  level: 'debug' | 'info' | 'warning' | 'error' = 'info',
  data?: Record<string, unknown>
): void {
  if (!enabled) return;
  const sdk = getSentrySdk();
  if (!sdk) return;
  sdk.addBreadcrumb({
    message: scrubPii(message),
    category,
    level,
    data: data ? (scrubUnknownPii(data) as Record<string, unknown>) : undefined,
  });
}

export function captureMonitoringException(
  error: unknown,
  extra?: Record<string, unknown>
): string | undefined {
  if (!enabled) return undefined;
  const sdk = getSentrySdk();
  if (!sdk) return undefined;
  const cleanExtra = extra ? (scrubUnknownPii(extra) as Record<string, unknown>) : undefined;
  const errObj = error instanceof Error ? error : new Error(scrubPii(String(error || 'Unknown error')));
  return sdk.captureException(errObj, cleanExtra ? { extra: cleanExtra } : undefined);
}

export function captureMonitoringMessage(
  message: string,
  level: 'info' | 'warning' | 'error' = 'warning',
  extra?: Record<string, unknown>
): string | undefined {
  if (!enabled) return undefined;
  const sdk = getSentrySdk();
  if (!sdk) return undefined;
  const cleanExtra = extra ? (scrubUnknownPii(extra) as Record<string, unknown>) : undefined;
  return sdk.captureMessage(scrubPii(message), {
    level,
    ...(cleanExtra ? { extra: cleanExtra } : {}),
  });
}
