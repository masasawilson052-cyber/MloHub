import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const VISIT_KEY = 'mlohub_pwa_visits';
const DISMISS_KEY = 'mlohub_pwa_install_dismissed';

let deferredPrompt: any = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export class PwaService {
  private static initialized = false;

  public static init(): void {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || this.initialized) return;
    this.initialized = true;

    try {
      const visits = Number(window.localStorage.getItem(VISIT_KEY) || '0') + 1;
      window.localStorage.setItem(VISIT_KEY, String(visits));
    } catch {}

    window.addEventListener('beforeinstallprompt', (e: any) => {
      e.preventDefault();
      deferredPrompt = e;
      notifyListeners();
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      notifyListeners();
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  public static subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  public static getVisitCount(): number {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return 0;
    try {
      return Number(window.localStorage.getItem(VISIT_KEY) || '0');
    } catch {
      return 0;
    }
  }

  public static isInstalled(): boolean {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      Boolean((window.navigator as any).standalone)
    );
  }

  public static isDismissed(): boolean {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  }

  public static dismissInstallBanner(): void {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {}
    notifyListeners();
  }

  public static canPromptInstall(): boolean {
    return Platform.OS === 'web' && !this.isInstalled() && Boolean(deferredPrompt);
  }

  /**
   * Customer prompt appears ONLY after the second visit (never on first load).
   */
  public static shouldShowCustomerInstallBanner(): boolean {
    return (
      this.canPromptInstall() &&
      !this.isDismissed() &&
      this.getVisitCount() >= 2
    );
  }

  public static async promptInstall(): Promise<boolean> {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    deferredPrompt = null;
    notifyListeners();
    return res?.outcome === 'accepted';
  }

  public static isWebPushSupported(): boolean {
    return (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
  }

  public static async getCurrentSubscription(): Promise<PushSubscription | null> {
    if (!this.isWebPushSupported()) return null;
    try {
      const reg = await navigator.serviceWorker.ready;
      return await reg.pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  /**
   * Called strictly after explicit user tap on 'Turn on alerts' (NEVER auto-asks).
   */
  public static async subscribeWebPush(
    userId: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.isWebPushSupported()) {
      return { success: false, error: 'Web Push is not supported in this browser.' };
    }
    const vapidPublicKey = (process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || '').trim();
    if (!vapidPublicKey) {
      return { success: false, error: 'Web Push VAPID public key is not configured yet.' };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { success: false, error: 'Notification permission was not granted.' };
    }

    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      }));

    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { success: false, error: 'Incomplete browser push subscription.' };
    }

    if (isSupabaseConfigured()) {
      const { error } = await supabase.from('web_push_subscriptions').upsert(
        {
          user_id: userId,
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          user_agent: navigator.userAgent.slice(0, 240),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,endpoint' }
      );
      if (error) return { success: false, error: error.message };
    }

    return { success: true };
  }
}
