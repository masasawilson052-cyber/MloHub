import { Platform, Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { supabase } from './supabase';
import { authStorage } from '../lib/authStorage';
import { router } from 'expo-router';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldPresentAlert: true,
    shouldShowList: true,
  }),
});

const PROMPTED_KEY = 'PUSH_NOTIFICATION_PROMPTED';

export const PushNotificationService = {
  /**
   * Initializes notification channels for Android.
   */
  async setupNotificationChannels(): Promise<void> {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Order Updates',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#E23744',
        sound: 'default',
        enableVibrate: true,
        showBadge: true,
      });
    }
  },

  /**
   * Registers push token with backend using register_push_token RPC.
   */
  async registerForPushNotificationsAsync(): Promise<string | null> {
    try {
      await this.setupNotificationChannels();

      if (!Device.isDevice) {
        console.log('[Push] Must use physical device for Push Notifications');
        return null;
      }

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        console.log('[Push] Failed to get push token permission');
        return null;
      }

      const tokenData = await Notifications.getExpoPushTokenAsync();
      const token = tokenData.data;

      if (token) {
        const platform = Platform.OS === 'ios' ? 'ios' : 'android';
        const deviceName = Device.modelName || 'device';

        // Call authoritative RPC
        const { error } = await supabase.rpc('register_push_token', {
          p_token: token,
          p_platform: platform,
          p_device_name: deviceName,
        });

        if (error) {
          console.warn('[Push] Error registering push token with backend:', error);
        } else {
          console.log('[Push] Push token registered successfully');
        }
      }

      return token;
    } catch (err) {
      console.error('[Push] Error during push registration:', err);
      return null;
    }
  },

  /**
   * Revokes the current push token from the backend.
   */
  async unregisterPushNotificationsAsync(token: string): Promise<boolean> {
    try {
      const { error } = await supabase.rpc('revoke_push_token', {
        p_token: token,
      });
      return !error;
    } catch (err) {
      console.error('[Push] Error revoking token:', err);
      return false;
    }
  },

  /**
   * Sets up listeners for incoming notifications and notification taps.
   */
  initNotificationListeners(): () => void {
    const responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      if (data && (data.orderNumber || data.orderId)) {
        const orderParam = data.orderNumber || data.orderId;
        router.push(`/(tabs)/orders?order=${orderParam}` as any);
      }
    });

    return () => {
      responseListener.remove();
    };
  },

  /**
   * Prompts user for push permissions after their first successful payment.
   */
  async promptPushPermissionsAfterPayment(isSwahili: boolean = false): Promise<void> {
    try {
      const alreadyPrompted = await authStorage.getItem(PROMPTED_KEY);
      if (alreadyPrompted === 'true') return;

      const { status } = await Notifications.getPermissionsAsync();
      if (status === 'granted') return;

      await authStorage.setItem(PROMPTED_KEY, 'true');

      Alert.alert(
        isSwahili ? 'Pata Taarifa za Oda Papo Hapo' : 'Get Real-Time Order Alerts',
        isSwahili
          ? 'Ruhusu taarifa za moja kwa moja ili ujue chakula kinapoandaliwa na kinapofika mlangoni pako.'
          : 'Allow notifications to know the exact moment your food is accepted, prepared, and arrives.',
        [
          {
            text: isSwahili ? 'Baadaye' : 'Not Now',
            style: 'cancel',
          },
          {
            text: isSwahili ? 'Ruhusu' : 'Enable Alerts',
            onPress: () => {
              this.registerForPushNotificationsAsync();
            },
          },
        ]
      );
    } catch (err) {
      console.warn('[Push] Pre-permission dialog error:', err);
    }
  },
};
