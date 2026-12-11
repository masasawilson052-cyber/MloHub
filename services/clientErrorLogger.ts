import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { runtimeConfig } from '../lib/runtimeConfig';

const DEVICE_HASH_KEY = 'mlohub_anon_device_hash';

function getAnonymousDeviceHash(): string {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      let existing = window.localStorage.getItem(DEVICE_HASH_KEY);
      if (!existing || existing.length < 8) {
        existing = `dev_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
        window.localStorage.setItem(DEVICE_HASH_KEY, existing);
      }
      return existing;
    }
  } catch {}
  return `dev_${Platform.OS}_${Math.random().toString(36).slice(2, 10)}`;
}

function scrubPii(input: string, maxLen: number): string {
  return String(input || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\+?[0-9]{9,15}/g, '[phone]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
    .trim()
    .slice(0, maxLen);
}

let lastSentAt = 0;
let initialized = false;

export class ClientErrorLogger {
  public static initGlobalHandlers(): void {
    if (initialized || Platform.OS !== 'web' || typeof window === 'undefined') return;
    initialized = true;

    window.addEventListener('error', (event: ErrorEvent) => {
      void this.capture(event.error || event.message || 'Window error', window.location?.pathname);
    });

    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || 'Unhandled promise rejection');
      const stack = reason instanceof Error ? reason.stack : undefined;
      void this.capture(msg, window.location?.pathname, stack);
    });
  }

  public static async capture(
    errorOrMessage: unknown,
    route?: string,
    explicitStack?: string
  ): Promise<void> {
    if (!isSupabaseConfigured()) return;
    // Client-side burst guard (server also enforces 20 / 15 min per device)
    const now = Date.now();
    if (now - lastSentAt < 2500) return;
    lastSentAt = now;

    const rawMsg =
      errorOrMessage instanceof Error
        ? errorOrMessage.message
        : typeof errorOrMessage === 'string'
        ? errorOrMessage
        : 'Client runtime error';
    const rawStack =
      explicitStack || (errorOrMessage instanceof Error ? errorOrMessage.stack || '' : '');

    const cleanMessage = scrubPii(rawMsg, 300);
    if (!cleanMessage) return;

    const cleanRoute = String(route || (typeof window !== 'undefined' ? window.location?.pathname : '/'))
      .split('?')[0]
      .slice(0, 160);

    try {
      await supabase.rpc('log_client_error_secure', {
        p_device_hash: getAnonymousDeviceHash(),
        p_message: cleanMessage,
        p_stack: rawStack ? scrubPii(rawStack, 1000) : null,
        p_route: cleanRoute,
        p_platform: Platform.OS,
        p_app_env: process.env.EXPO_PUBLIC_APP_ENV || (runtimeConfig.isProduction ? 'production' : 'staging'),
      });
    } catch {
      // Never cascade error logging failures
    }
  }
}
