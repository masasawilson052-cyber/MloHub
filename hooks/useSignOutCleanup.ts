import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { supabase } from '../services/supabase';
import { authStorage } from '../lib/authStorage';
import { OfflineCacheService } from '../services/offlineCache.service';
import { executeSignOutCleanup } from '../utils/signOutCleanupLogic';

const EXPO_TOKEN_KEY = 'MLOHUB_LAST_EXPO_PUSH_TOKEN';
const DEVICE_FP_KEY = 'MLOHUB_DEVICE_FINGERPRINT';

export interface SignOutPlatformDeps {
  deactivateDevice: (token: string | null, fingerprint: string | null) => Promise<void>;
  deleteWebSubscription: () => Promise<void>;
  dismissAllNotifications: () => Promise<void>;
  clearBadge: () => Promise<void>;
  endLiveActivities: () => Promise<void>;
}

async function defaultDeactivateDevice(token: string | null, fingerprint: string | null): Promise<void> {
  if (!token && !fingerprint) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await supabase.rpc('deactivate_device_secure', {
      p_token: token,
      p_device_fingerprint: fingerprint,
    });
    if (!error) return;
  }
}

async function defaultDeleteWebSubscription(): Promise<void> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager?.getSubscription();
    if (sub?.endpoint) {
      await supabase.from('web_push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // non-fatal
  }
}

export async function runSignOutCleanup(overrides?: Partial<SignOutPlatformDeps>): Promise<void> {
  const token = await authStorage.getItem(EXPO_TOKEN_KEY).catch(() => null);
  const fp = await authStorage.getItem(DEVICE_FP_KEY).catch(() => null);

  const deps: SignOutPlatformDeps = {
    deactivateDevice: overrides?.deactivateDevice ?? defaultDeactivateDevice,
    deleteWebSubscription: overrides?.deleteWebSubscription ?? defaultDeleteWebSubscription,
    dismissAllNotifications:
      overrides?.dismissAllNotifications ??
      (async () => {
        if (Platform.OS !== 'web') await Notifications.dismissAllNotificationsAsync().catch(() => {});
      }),
    clearBadge:
      overrides?.clearBadge ??
      (async () => {
        if (Platform.OS !== 'web') await Notifications.setBadgeCountAsync(0).catch(() => {});
      }),
    endLiveActivities: overrides?.endLiveActivities ?? (async () => {}),
  };

  await executeSignOutCleanup({
    deactivateDevice: () => deps.deactivateDevice(token, fp),
    deleteWebSubscription: deps.deleteWebSubscription,
    dismissAllNotifications: deps.dismissAllNotifications,
    clearBadge: deps.clearBadge,
    endLiveActivities: deps.endLiveActivities,
  });
  await OfflineCacheService.clearUserScoped().catch(() => {});
}
