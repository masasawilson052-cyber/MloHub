import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { getBuildInfo } from '../../lib/buildInfo';
import { getOtaAboutInfo } from '../../lib/otaUpdates';
import {
  ANALYTICS_DEVICE_KEY,
  AnalyticsStorage,
  createAnalyticsTracker,
  QueuedAnalyticsEvent,
} from './analyticsQueue';

function getPlatformOs(): string {
  try {
    return (require('react-native') as { Platform?: { OS?: string } }).Platform?.OS || 'web';
  } catch {
    return 'node';
  }
}

function getAppVariantSafe(): string {
  try {
    return (require('../../lib/appVariant') as { getAppPlatformVariant: () => string }).getAppPlatformVariant();
  } catch {
    return 'customer';
  }
}

function generateUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const sessionId = generateUuidV4();
let cachedDeviceHash = 'dev_unknown';
let currentRoute = '/';
let currentLang = 'en';
let currentNetwork = 'online';
let lifecycleInitialized = false;

const storageAdapter: AnalyticsStorage = {
  async getItem(key: string) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async setItem(key: string, val: string) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, val);
        return;
      }
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      await AsyncStorage.setItem(key, val);
    } catch {
      // Ignore
    }
  },
};

void storageAdapter.getItem(ANALYTICS_DEVICE_KEY).then((existing) => {
  if (existing && existing.length >= 8) {
    cachedDeviceHash = existing;
    return;
  }
  cachedDeviceHash = `dev_${generateUuidV4().replace(/-/g, '').slice(0, 16)}`;
  void storageAdapter.setItem(ANALYTICS_DEVICE_KEY, cachedDeviceHash);
});

async function sendBatchRpc(events: QueuedAnalyticsEvent[]): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const { error } = await supabase.rpc('track_events_secure', { p_events: events });
    return !error;
  } catch {
    return false;
  }
}

function sendBeaconBatchWeb(events: QueuedAnalyticsEvent[]): boolean {
  if (getPlatformOs() !== 'web' || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
    return false;
  }
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim();
  const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return false;
  try {
    const endpoint = `${url}/rest/v1/rpc/track_events_secure?apikey=${encodeURIComponent(key)}`;
    const blob = new Blob([JSON.stringify({ p_events: events })], { type: 'application/json' });
    return navigator.sendBeacon(endpoint, blob);
  } catch {
    return false;
  }
}

export const analytics = createAnalyticsTracker({
  storage: storageAdapter,
  sendBatch: sendBatchRpc,
  sendBeaconBatch: sendBeaconBatchWeb,
  getContext: () => {
    const ota = getOtaAboutInfo();
    return {
      sessionId,
      deviceHash: cachedDeviceHash,
      appVariant: getAppVariantSafe(),
      appVersion: `${ota.appVersion} (${getBuildInfo().commit || 'dev'})`,
      updateId: ota.updateId,
      platform: getPlatformOs(),
      route: currentRoute,
      lang: currentLang,
      network: currentNetwork,
    };
  },
});

export function setAnalyticsContext(ctx: { route?: string; lang?: string; network?: string }): void {
  if (ctx.route) currentRoute = ctx.route.split('?')[0].slice(0, 80);
  if (ctx.lang) currentLang = ctx.lang;
  if (ctx.network) currentNetwork = ctx.network;
}

export function initAnalyticsLifecycle(): () => void {
  if (lifecycleInitialized) return () => {};
  lifecycleInitialized = true;
  void analytics.ensureHydrated();

  let sub: { remove: () => void } | null = null;
  try {
    const { AppState } = require('react-native');
    sub = AppState.addEventListener('change', (state: string) => {
      if (state === 'background' || state === 'inactive') {
        void analytics.flush(false);
      }
    });
  } catch {
    // Ignore in Node/test
  }

  const onPageHide = () => {
    void analytics.flush(true);
  };
  const onVisChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void analytics.flush(true);
    }
  };

  if (getPlatformOs() === 'web' && typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisChange);
  }

  return () => {
    sub?.remove();
    if (getPlatformOs() === 'web' && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisChange);
    }
  };
}
