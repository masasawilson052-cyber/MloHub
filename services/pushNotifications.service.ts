import { log } from '../lib/log';
import { Platform, Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { supabase } from './supabase';
import { authStorage } from '../lib/authStorage';
import { translate, getActiveLanguage } from '../i18n/translate';
import { sanitizeNotificationUrl } from '../utils/notificationRouting';
import { getActiveOrderNumber, notifyActiveOrderRefresh } from '../utils/activeOrderScreen';
import { getAppPlatformVariant } from '../lib/appVariant';

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = (notification.request.content.data || {}) as Record<string, unknown>;
    const orderNum = data.orderNumber ? String(data.orderNumber).replace(/^#/, '') : null;
    const activeOrder = getActiveOrderNumber();
    if (orderNum && activeOrder && orderNum === activeOrder) {
      notifyActiveOrderRefresh(orderNum);
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: true,
        shouldShowBanner: false,
        shouldPresentAlert: false,
        shouldShowList: false,
      };
    }
    return {
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldPresentAlert: true,
      shouldShowList: true,
    };
  },
});

const PROMPTED_KEY = 'PUSH_NOTIFICATION_PROMPTED';
const RESTAURANT_SHIFT_PROMPTED_KEY = 'RESTAURANT_SHIFT_PUSH_PROMPTED';
const EXPO_TOKEN_KEY = 'MLOHUB_LAST_EXPO_PUSH_TOKEN';
const DEVICE_FP_KEY = 'MLOHUB_DEVICE_FINGERPRINT';
const DEFAULT_EAS_PROJECT_ID = '3a4da51d-efd1-4ace-b463-419431f867a5';

async function getOrCreateDeviceFingerprint(): Promise<string> {
  const existing = await authStorage.getItem(DEVICE_FP_KEY).catch(() => null);
  if (existing) return existing;
  const fp = `dev_${Platform.OS}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  await authStorage.setItem(DEVICE_FP_KEY, fp).catch(() => {});
  return fp;
}

function getEasProjectId(): string {
  return (
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ||
    DEFAULT_EAS_PROJECT_ID
  );
}

export const PushNotificationService = {
  async setupNotificationChannels(): Promise<void> {
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'Order Updates',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('kitchen', {
      name: 'Kitchen Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 500, 250, 500, 250, 500],
      sound: 'new-order-chime.wav',
      enableVibrate: true,
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('payments', {
      name: 'Payments & Receipts',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('reservations', {
      name: 'Table Reservations',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('staff', {
      name: 'Staff & Operations',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('promotions', {
      name: 'Offers & Updates',
      importance: Notifications.AndroidImportance.LOW,
      showBadge: false,
    });
  },

  async registerTokenWithBackend(token: string): Promise<void> {
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const fp = await getOrCreateDeviceFingerprint();
    const appVersion = Constants.expoConfig?.version || '1.0.0';
    await authStorage.setItem(EXPO_TOKEN_KEY, token).catch(() => {});
    const { error } = await supabase.rpc('register_device_secure', {
      p_token: token,
      p_platform: platform,
      p_device_fingerprint: fp,
      p_device_model: Device.modelName || 'device',
      p_app_version: appVersion,
      p_os_version: Device.osVersion || null,
      p_locale: getActiveLanguage(),
      p_app_variant: getAppPlatformVariant(),
    });
    if (error) {
      log.warn('[Push] register_device_secure error:', error.message);
    }
  },

  async registerIfGrantedOnStartOrSignIn(): Promise<string | null> {
    if (Platform.OS === 'web') return null;
    try {
      await this.setupNotificationChannels();
      if (!Device.isDevice) return null;
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') return null;
      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId: getEasProjectId() });
      const token = tokenData.data;
      if (token) await this.registerTokenWithBackend(token);
      return token || null;
    } catch (err) {
      log.warn('[Push] Auto-registration skipped:', err);
      return null;
    }
  },

  async registerForPushNotificationsAsync(): Promise<string | null> {
    try {
      await this.setupNotificationChannels();
      if (!Device.isDevice) return null;
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') return null;
      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId: getEasProjectId() });
      const token = tokenData.data;
      if (token) await this.registerTokenWithBackend(token);
      return token || null;
    } catch (err) {
      log.error('[Push] Error during push registration:', err);
      return null;
    }
  },

  async unregisterPushNotificationsAsync(token: string): Promise<boolean> {
    try {
      const { error } = await supabase.rpc('revoke_push_token', { p_token: token });
      return !error;
    } catch {
      return false;
    }
  },

  handleNotificationResponse(response: Notifications.NotificationResponse | null | undefined): void {
    const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
    if (!data) return;
    const safeUrl = sanitizeNotificationUrl(
      data.url ?? (data.orderNumber ? `/o/${String(data.orderNumber)}` : undefined),
    );
    router.push(safeUrl as any);
  },

  initNotificationListeners(): () => void {
    if (Platform.OS === 'web') return () => {};

    void Notifications.getLastNotificationResponseAsync().then((lastResp) => {
      if (lastResp) {
        this.handleNotificationResponse(lastResp);
        void Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
      }
    });

    const responseListener = Notifications.addNotificationResponseReceivedListener((resp) => {
      this.handleNotificationResponse(resp);
    });

    const tokenListener = Notifications.addPushTokenListener((newTok) => {
      const tok = typeof newTok?.data === 'string' ? newTok.data : null;
      if (tok) void this.registerTokenWithBackend(tok);
    });

    return () => {
      responseListener.remove();
      tokenListener.remove();
    };
  },

  async promptRestaurantPushAfterShiftStart(lang?: string | boolean): Promise<void> {
    if (Platform.OS === 'web') return;
    try {
      await this.setupNotificationChannels();
      const { status } = await Notifications.getPermissionsAsync();
      if (status === 'granted') {
        await this.registerForPushNotificationsAsync();
        return;
      }
      const alreadyPrompted = await authStorage.getItem(RESTAURANT_SHIFT_PROMPTED_KEY);
      if (alreadyPrompted === 'true') return;
      await authStorage.setItem(RESTAURANT_SHIFT_PROMPTED_KEY, 'true');

      const l = lang === true || lang === 'sw' ? 'sw' : lang === false ? 'en' : getActiveLanguage();
      Alert.alert(
        translate('notifications.prompt.shiftTitle', l),
        translate('notifications.prompt.shiftBody', l),
        [
          { text: translate('notifications.prompt.notNow', l), style: 'cancel' },
          { text: translate('notifications.prompt.enable', l), onPress: () => void this.registerForPushNotificationsAsync() },
        ],
      );
    } catch (err) {
      log.warn('[Push] Restaurant shift push prompt error:', err);
    }
  },

  async promptPushPermissionsAfterPayment(lang?: string | boolean): Promise<void> {
    if (Platform.OS === 'web') return;
    try {
      const alreadyPrompted = await authStorage.getItem(PROMPTED_KEY);
      if (alreadyPrompted === 'true') return;
      const { status } = await Notifications.getPermissionsAsync();
      if (status === 'granted') return;
      await authStorage.setItem(PROMPTED_KEY, 'true');

      const l = lang === true || lang === 'sw' ? 'sw' : lang === false ? 'en' : getActiveLanguage();
      Alert.alert(
        translate('notifications.prompt.paymentTitle', l),
        translate('notifications.prompt.paymentBody', l),
        [
          {
            text: translate('notifications.prompt.notNow', l),
            style: 'cancel',
            onPress: () => {
              Alert.alert(
                translate('notifications.prompt.deniedSmsTitle', l),
                translate('notifications.prompt.deniedSmsBody', l)
              );
            },
          },
          {
            text: translate('notifications.prompt.enable', l),
            onPress: () => {
              void this.registerForPushNotificationsAsync().then((tok) => {
                if (!tok) {
                  Alert.alert(
                    translate('notifications.prompt.deniedSmsTitle', l),
                    translate('notifications.prompt.deniedSmsBody', l)
                  );
                }
              });
            },
          },
        ],
      );
    } catch (err) {
      log.warn('[Push] Pre-permission dialog error:', err);
    }
  },
};
