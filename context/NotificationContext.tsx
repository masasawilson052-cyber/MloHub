import { log } from '../lib/log';
import { IS_DEMO_BUILD } from '../lib/buildFlavor';
import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { RealtimeEventEngine } from '../db/realtime/eventEngine';
import { runtimeConfig } from '../lib/runtimeConfig';
import { NotificationRepository } from '../repositories/notifications.repository';
import { NotificationPreferencesRepository } from '../repositories/notificationPreferences.repository';
import {
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  MARKETING_CONSENT_POLICY_VERSION,
} from '../utils/notificationSettingsMapping';
import { NotificationChannel } from '../types/domain';
import { useAuth } from './AuthContext';
import { RealtimeService } from '../services/RealtimeService';

export type NotificationType =
  | 'reservation_confirmed'
  | 'reservation_pending'
  | 'reservation_cancelled'
  | 'reservation_reminder'
  | 'custom_meal_received'
  | 'custom_meal_accepted'
  | 'custom_meal_rejected'
  | 'custom_meal_preparing'
  | 'custom_meal_ready'
  | 'payment_success'
  | 'payment_failed'
  | 'review_reminder'
  | 'promotion';

export type NotificationCategory = 'all' | 'reservation' | 'order' | 'payment' | 'offer';

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  category: 'reservation' | 'order' | 'payment' | 'offer';
  titleEn: string;
  titleSw: string;
  messageEn: string;
  messageSw: string;
  isRead: boolean;
  createdAt: string;
  timeAgoEn: string;
  timeAgoSw: string;
  restaurantName?: string;
  restaurantId?: string;
  reservationDate?: string;
  reservationTime?: string;
  guests?: string;
  address?: string;
  cancellationReasonEn?: string;
  cancellationReasonSw?: string;
  dishName?: string;
  price?: number;
  prepTime?: string;
  paymentAmount?: number;
  paymentMethod?: string;
  referenceNumber?: string;
  discountPercentage?: number;
  actionType?:
    | 'view_reservation'
    | 'view_receipt'
    | 'rate_restaurant'
    | 'rate_order'
    | 'view_order'
    | 'retry_payment'
    | 'get_directions'
    | 'find_restaurant'
    | 'edit_request';
  data?: Record<string, any>;
  actionRoute?: string;
}

export interface NotificationPreferences {
  reservationUpdates: boolean;
  reservationReminders: boolean;
  customMealUpdates: boolean;
  paymentNotifications: boolean;
  ratingReminders: boolean;
  restaurantMilestones: boolean;
  systemAnnouncements: boolean;
  offersPromotions: boolean;
  nearbySuggestions: boolean;
  pushEnabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

const INITIAL_PREFERENCES: NotificationPreferences = {
  reservationUpdates: true,
  reservationReminders: true,
  customMealUpdates: true,
  paymentNotifications: true,
  ratingReminders: true,
  restaurantMilestones: true,
  systemAnnouncements: true,
  offersPromotions: false,
  nearbySuggestions: false,
  pushEnabled: true,
  smsEnabled: true,
  emailEnabled: false,
  quietHoursEnabled: false,
  quietHoursStart: DEFAULT_QUIET_HOURS_START,
  quietHoursEnd: DEFAULT_QUIET_HOURS_END,
};

function loadDemoNotifications(): Notification[] {
  if (!IS_DEMO_BUILD || !runtimeConfig.allowLocalDataFallbacks) {
    return [];
  }
  try {
    return require('../demo/sampleNotifications').INITIAL_NOTIFICATIONS || [];
  } catch {
    return [];
  }
}

function mapDomainNotificationToContext(dn: any): Notification {
  const payload = dn.payload || {};
  const cat = (dn.category || 'ORDER').toLowerCase();
  const mappedCategory: 'reservation' | 'order' | 'payment' | 'offer' =
    cat === 'reservation' ? 'reservation' : cat === 'payment' ? 'payment' : cat === 'offer' ? 'offer' : 'order';

  return {
    id: dn.id,
    userId: dn.userId,
    type: (dn.type?.toLowerCase() || 'order') as NotificationType,
    category: mappedCategory,
    titleEn: dn.titleEn || 'Notification',
    titleSw: dn.titleSw || 'Taarifa',
    messageEn: dn.messageEn || '',
    messageSw: dn.messageSw || '',
    isRead: dn.isRead ?? false,
    createdAt: dn.createdAt,
    timeAgoEn: 'Just now',
    timeAgoSw: 'Hivi punde',
    restaurantName: payload.restaurant_name || payload.restaurantName,
    restaurantId: dn.restaurantId || payload.restaurant_id || payload.restaurantId,
    reservationDate: payload.reservation_date || payload.reservationDate,
    reservationTime: payload.reservation_time || payload.reservationTime,
    guests: payload.party_size ? `${payload.party_size} Guests` : undefined,
    address: payload.address,
    cancellationReasonEn: payload.cancellation_reason_en || payload.rejectionReason,
    cancellationReasonSw: payload.cancellation_reason_sw,
    dishName: payload.dish_name || payload.dishName,
    price: payload.amount_tzs || payload.priceTzs,
    paymentAmount: payload.payment_amount || payload.amountTzs,
    paymentMethod: payload.payment_method || payload.paymentMethod,
    referenceNumber: payload.reference_number || payload.providerReference,
    actionType: dn.actionType || (mappedCategory === 'reservation' ? 'view_reservation' : mappedCategory === 'payment' ? 'view_receipt' : 'view_order'),
  };
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  preferences: NotificationPreferences;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void> | void;
  markAllAsRead: () => Promise<void> | void;
  deleteNotification: (id: string) => Promise<void> | void;
  clearAll: () => Promise<void> | void;
  addNotification: (notification: Omit<Notification, 'id' | 'createdAt' | 'isRead'> & { id?: string }) => void;
  updatePreference: <K extends keyof NotificationPreferences>(key: K, value: NotificationPreferences[K]) => Promise<void> | void;
  simulateIncomingNotification: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>(loadDemoNotifications);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences>(INITIAL_PREFERENCES);

  const refreshNotifications = useCallback(async () => {
    if (!runtimeConfig.allowLocalDataFallbacks) {
      if (user?.id) {
        setIsLoading(true);
        setError(null);
        try {
          const list = await NotificationRepository.listForUser(user.id);
          setNotifications((list || []).map(mapDomainNotificationToContext));
        } catch (e: any) {
          log.warn('[NotificationContext] Failed to load canonical notifications:', e);
          setError(e?.message || 'Failed to load notifications.');
        } finally {
          setIsLoading(false);
        }
      } else {
        setNotifications([]);
        setIsLoading(false);
        setError(null);
      }
    }
  }, [user?.id]);

  const refreshPreferences = useCallback(async () => {
    if (!runtimeConfig.allowLocalDataFallbacks && user?.id) {
      try {
        const [rows, marketingConsent] = await Promise.all([
          NotificationPreferencesRepository.getPreferences(user.id),
          NotificationPreferencesRepository.getMarketingConsent(user.id, 'PUSH'),
        ]);
        setPreferences((prev) => {
          const updated = { ...prev, offersPromotions: Boolean(marketingConsent?.consented) };
          for (const row of rows || []) {
            if (row.category === 'REVIEW') {
              updated.ratingReminders = row.enabled;
            } else if (row.category === 'RESTAURANT') {
              updated.restaurantMilestones = row.enabled;
            } else if (row.category === 'SYSTEM') {
              updated.systemAnnouncements = row.enabled;
            } else if (row.channel === 'SMS' && (row.category === 'ALL' || !row.category)) {
              updated.smsEnabled = row.enabled;
            } else if (row.channel === 'PUSH' && (row.category === 'ALL' || !row.category)) {
              updated.pushEnabled = row.enabled;
              updated.quietHoursEnabled = Boolean(row.quietHoursEnabled);
              if (row.quietHoursStart) updated.quietHoursStart = row.quietHoursStart;
              if (row.quietHoursEnd) updated.quietHoursEnd = row.quietHoursEnd;
            } else if (row.channel === 'EMAIL' && (row.category === 'ALL' || !row.category)) {
              updated.emailEnabled = row.enabled;
            }
          }
          return updated;
        });
      } catch (e) {
        log.warn('[NotificationContext] Failed to load canonical notification preferences:', e);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    refreshNotifications();
    refreshPreferences();
  }, [refreshNotifications, refreshPreferences]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void Notifications.setBadgeCountAsync(unreadCount).catch(() => {});
  }, [unreadCount]);

  const markAsRead = async (id: string) => {
    if (runtimeConfig.allowLocalDataFallbacks) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      return;
    }
    try {
      await NotificationRepository.markAsRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
    } catch (e) {
      log.warn('[NotificationContext] markAsRead error:', e);
    }
  };

  const markAllAsRead = async () => {
    if (runtimeConfig.allowLocalDataFallbacks) {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      return;
    }
    if (user?.id) {
      try {
        await NotificationRepository.markAllAsRead(user.id);
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      } catch (e) {
        log.warn('[NotificationContext] markAllAsRead error:', e);
      }
    }
  };

  const deleteNotification = async (id: string) => {
    if (runtimeConfig.allowLocalDataFallbacks) {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      return;
    }
    try {
      await NotificationRepository.archiveNotification(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    } catch (e) {
      log.warn('[NotificationContext] deleteNotification error:', e);
    }
  };

  const clearAll = async () => {
    if (runtimeConfig.allowLocalDataFallbacks) {
      setNotifications([]);
      return;
    }
    const currentList = [...notifications];
    const results = await Promise.allSettled(
      currentList.map((notif) => NotificationRepository.archiveNotification(notif.id))
    );
    const failures = results.filter((r) => r.status === 'rejected');
    if (failures.length > 0) {
      log.warn(`[NotificationContext] clearAll: ${failures.length} archive operations failed.`);
    }
    await refreshNotifications();
  };

  const addNotification = (notificationData: Omit<Notification, 'id' | 'createdAt' | 'isRead'> & { id?: string }) => {
    if (!runtimeConfig.allowLocalDataFallbacks) return;
    const notifId = notificationData.id || `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    setNotifications((prev) => {
      if (prev.some((n) => n.id === notifId)) {
        return prev;
      }
      const newNotif: Notification = {
        ...notificationData,
        id: notifId,
        createdAt: new Date().toISOString(),
        isRead: false,
      };
      return [newNotif, ...prev];
    });
  };

  const updatePreference = async <K extends keyof NotificationPreferences>(
    key: K,
    value: NotificationPreferences[K]
  ) => {
    const prevPreferences = { ...preferences };
    setPreferences((prev) => ({ ...prev, [key]: value }));

    if (!runtimeConfig.allowLocalDataFallbacks && user?.id) {
      try {
        if (key === 'offersPromotions') {
          await NotificationPreferencesRepository.updateMarketingConsent({
            channel: 'PUSH',
            consented: Boolean(value),
            policyVersion: MARKETING_CONSENT_POLICY_VERSION,
          });
          return;
        }

        if (key === 'quietHoursEnabled' || key === 'quietHoursStart' || key === 'quietHoursEnd') {
          const nextQhEnabled = key === 'quietHoursEnabled' ? Boolean(value) : prevPreferences.quietHoursEnabled;
          const nextQhStart = key === 'quietHoursStart' ? String(value) : prevPreferences.quietHoursStart;
          const nextQhEnd = key === 'quietHoursEnd' ? String(value) : prevPreferences.quietHoursEnd;
          await Promise.all([
            NotificationPreferencesRepository.updatePreference({
              channel: 'PUSH',
              category: 'ALL',
              enabled: prevPreferences.pushEnabled,
              quietHoursEnabled: nextQhEnabled,
              quietHoursStart: nextQhStart,
              quietHoursEnd: nextQhEnd,
            }),
            NotificationPreferencesRepository.updatePreference({
              channel: 'SMS',
              category: 'ALL',
              enabled: prevPreferences.smsEnabled,
              quietHoursEnabled: nextQhEnabled,
              quietHoursStart: nextQhStart,
              quietHoursEnd: nextQhEnd,
            }),
            NotificationPreferencesRepository.updatePreference({
              channel: 'EMAIL',
              category: 'ALL',
              enabled: prevPreferences.emailEnabled,
              quietHoursEnabled: nextQhEnabled,
              quietHoursStart: nextQhStart,
              quietHoursEnd: nextQhEnd,
            }),
          ]);
          return;
        }

        let channel: NotificationChannel = 'PUSH';
        let category = 'ALL';

        if (key === 'pushEnabled') {
          channel = 'PUSH';
          category = 'ALL';
        } else if (key === 'smsEnabled') {
          channel = 'SMS';
          category = 'ALL';
        } else if (key === 'emailEnabled') {
          channel = 'EMAIL';
          category = 'ALL';
        } else if (key === 'ratingReminders') {
          channel = 'PUSH';
          category = 'REVIEW';
        } else if (key === 'restaurantMilestones') {
          channel = 'PUSH';
          category = 'RESTAURANT';
        } else if (key === 'systemAnnouncements') {
          channel = 'PUSH';
          category = 'SYSTEM';
        } else {
          return;
        }

        await NotificationPreferencesRepository.updatePreference({
          channel,
          category,
          enabled: Boolean(value),
          quietHoursEnabled: category === 'ALL' ? prevPreferences.quietHoursEnabled : false,
          quietHoursStart: prevPreferences.quietHoursStart,
          quietHoursEnd: prevPreferences.quietHoursEnd,
        });
      } catch (err) {
        log.warn('[NotificationContext] Failed to persist preference to database, reverting:', err);
        setPreferences(prevPreferences);
        throw err;
      }
    }
  };

  useEffect(() => {
    let unsubRealtimeUser: (() => void) | undefined;
    if (user?.id) {
      unsubRealtimeUser = RealtimeService.subscribeToNotifications(user.id, () => {
        refreshNotifications();
      });
    }

    // 1. Listen for real-time order updates across the platform
    const unsubOrders = RealtimeEventEngine.subscribe('orders:*', () => {
      if (!runtimeConfig.allowLocalDataFallbacks) {
        refreshNotifications();
      }
    });

    // 2. Listen for platform announcements
    const unsubAnnouncements = RealtimeEventEngine.subscribe('announcements:broadcast', () => {
      if (!runtimeConfig.allowLocalDataFallbacks) {
        refreshNotifications();
      }
    });

    return () => {
      unsubRealtimeUser?.();
      unsubOrders();
      unsubAnnouncements();
    };
  }, [user?.id, refreshNotifications]);

  // Simulator helper for testing real-time updates (strictly demo / test only)
  const simulateIncomingNotification = () => {
    if (!runtimeConfig.isDemo) return;

    const simTypes: Omit<Notification, 'id' | 'createdAt' | 'isRead'>[] = [
      {
        userId: 'user-1',
        type: 'custom_meal_ready',
        category: 'order',
        titleEn: 'Your Custom Meal Is Ready!',
        titleSw: 'Mlo Wako Maalum Uko Tayari!',
        messageEn: 'Chef at restaurant has finished cooking your custom meal. It is ready!',
        messageSw: 'Mpishi amemaliza kuandaa mlo wako maalum. Uko tayari!',
        timeAgoEn: 'Just now',
        timeAgoSw: 'Sasa hivi',
        restaurantName: 'Demo Kitchen',
        dishName: 'Custom Dish',
        actionType: 'view_order',
      },
      {
        userId: 'user-1',
        type: 'reservation_confirmed',
        category: 'reservation',
        titleEn: 'Table Reservation Confirmed',
        titleSw: 'Nafasi ya Meza Imethibitishwa',
        messageEn: 'Your table reservation has been confirmed.',
        messageSw: 'Nafasi yako ya meza imethibitishwa.',
        timeAgoEn: 'Just now',
        timeAgoSw: 'Sasa hivi',
        restaurantName: 'Demo Restaurant',
        reservationTime: '08:00 PM',
        guests: '2 Guests',
        address: 'Dar es Salaam',
        actionType: 'view_reservation',
      },
    ];

    const randomChoice = simTypes[Math.floor(Math.random() * simTypes.length)];
    addNotification(randomChoice);
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        error,
        preferences,
        refreshNotifications,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        clearAll,
        addNotification,
        updatePreference,
        simulateIncomingNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = (): NotificationContextType => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
