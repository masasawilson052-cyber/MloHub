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
import { emitInAppBanner } from '../components/notifications/inAppBannerStore';
import { openSoftAskSheet, SoftAskPayload } from '../components/notifications/softAskStore';
import { NotificationPreferencesRepository } from '../repositories/notificationPreferences.repository';

export function resolveNotificationResponseUrl(
  response: Pick<Notifications.NotificationResponse, 'actionIdentifier' | 'notification'> | null | undefined
): string | null {
  const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const orderNum = data.orderNumber ? String(data.orderNumber).replace(/^#/, '').trim() : '';
  if (response?.actionIdentifier === 'call_rider' && orderNum) {
    return `/o/${encodeURIComponent(orderNum)}?call=rider`;
  }
  if (response?.actionIdentifier === 'track' && orderNum) {
    return `/o/${encodeURIComponent(orderNum)}`;
  }
  return sanitizeNotificationUrl(
    data.url ?? (orderNum ? `/o/${encodeURIComponent(orderNum)}` : undefined)
  );
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = (notification.request.content.data || {}) as Record<string, unknown>;
    const orderNum = data.orderNumber ? String(data.orderNumber).replace(/^#/, '').trim() : null;
    const activeOrder = getActiveOrderNumber();
    if (orderNum && activeOrder && orderNum === activeOrder) {
      notifyActiveOrderRefresh(orderNum);
    }

    if (getAppPlatformVariant() !== 'partner') {
      const title = notification.request.content.title || '';
      const category = typeof data.category === 'string' ? data.category : undefined;
      const restaurantName =
        typeof data.restaurantName === 'string' ? data.restaurantName : undefined;
      const stage = typeof data.stage === 'string' ? data.stage : undefined;

      emitInAppBanner({
        id: notification.request.identifier || `${Date.now()}`,
        category,
        orderNumber: orderNum,
        title,
        restaurantName,
        stage,
        activeOrderNumber: activeOrder,
      });

      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: true,
        shouldShowBanner: false,
        shouldPresentAlert: false,
        shouldShowList: false,
      };
    }

    if (orderNum && activeOrder && orderNum === activeOrder) {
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

export const PUSH_PROMPTED_KEY = 'PUSH_NOTIFICATION_PROMPTED';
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

export function getCustomerChannelConfigs(lang: 'en' | 'sw' = getActiveLanguage()) {
  return [
    {
      id: 'orders',
      name: translate('notifChannelOrders', lang),
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    },
    {
      id: 'payments',
      name: translate('notifChannelPayments', lang),
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    },
    {
      id: 'reservations',
      name: translate('notifChannelReservations', lang),
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
      showBadge: true,
    },
    {
      id: 'promotions',
      name: translate('notifChannelOffers', lang),
      importance: Notifications.AndroidImportance.LOW,
      showBadge: false,
    },
  ];
}

export const PushNotificationService = {
  async registerNotificationCategories(lang: 'en' | 'sw' = getActiveLanguage()): Promise<void> {
    if (Platform.OS === 'web') return;
    if (getAppPlatformVariant() === 'partner') return;
    try {
      const trackTitle = translate('notifActionTrack', lang);
      const callRiderTitle = translate('notifActionCallRider', lang);
      await Notifications.setNotificationCategoryAsync('order_on_the_way', [
        { identifier: 'track', buttonTitle: trackTitle, options: { opensAppToForeground: true } },
        { identifier: 'call_rider', buttonTitle: callRiderTitle, options: { opensAppToForeground: true } },
      ]);
      await Notifications.setNotificationCategoryAsync('order_update', [
        { identifier: 'track', buttonTitle: trackTitle, options: { opensAppToForeground: true } },
      ]);
    } catch {
      // ignore if unsupported in environment
    }
  },

  async setupNotificationChannels(lang: 'en' | 'sw' = getActiveLanguage()): Promise<void> {
    if (Platform.OS !== 'android') return;
    const variant = getAppPlatformVariant();

    if (variant !== 'partner') {
      for (const ch of getCustomerChannelConfigs(lang)) {
        await Notifications.setNotificationChannelAsync(ch.id, ch);
      }
      await Notifications.deleteNotificationChannelAsync?.('kitchen').catch(() => {});
      await Notifications.deleteNotificationChannelAsync?.('staff').catch(() => {});
      return;
    }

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
      await this.registerNotificationCategories();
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
      await this.registerNotificationCategories();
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
    const safeUrl = resolveNotificationResponseUrl(response);
    if (!safeUrl) return;
    router.push(safeUrl as any);
  },

  initNotificationListeners(): () => void {
    if (Platform.OS === 'web') return () => {};

    void this.registerNotificationCategories();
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

  async promptPushPermissionsAfterPayment(
    payloadOrLang?: SoftAskPayload | string | boolean
  ): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    try {
      const alreadyPrompted = await authStorage.getItem(PUSH_PROMPTED_KEY);
      if (alreadyPrompted === 'true') return false;
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'undetermined') return false;
      await authStorage.setItem(PUSH_PROMPTED_KEY, 'true');
      const payload: SoftAskPayload =
        typeof payloadOrLang === 'object' && payloadOrLang !== null ? payloadOrLang : {};
      openSoftAskSheet(payload);
      return true;
    } catch (err) {
      log.warn('[Push] Soft ask prompt error:', err);
      return false;
    }
  },

  async setOrderUpdatesSmsFallback(): Promise<void> {
    await NotificationPreferencesRepository.updateMyPreferences({
      order_updates_channel: 'SMS',
    }).catch(() => {});
  },
};
