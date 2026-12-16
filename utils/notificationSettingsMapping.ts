export type SettingStorageKind = 'locked' | 'notification_preferences' | 'marketing_consents';

export interface RouteCategorySettingItem {
  category:
    | 'ORDER'
    | 'PAYMENT'
    | 'RESERVATION'
    | 'QUOTE'
    | 'SECURITY'
    | 'REVIEW'
    | 'RESTAURANT'
    | 'SYSTEM'
    | 'PROMOTION';
  userCanMute: boolean;
  storage: SettingStorageKind;
  preferenceKey: string;
  titleKey: string;
  subtitleKey: string;
  defaultEnabled: boolean;
}

/**
 * 1:1 mapping with public._notification_route categories (excluding admin-only STAFF,
 * which is governed by staff_notification_preferences).
 */
export const ROUTE_CATEGORY_SETTINGS: RouteCategorySettingItem[] = [
  {
    category: 'ORDER',
    userCanMute: false,
    storage: 'locked',
    preferenceKey: 'orderUpdates',
    titleKey: 'notifications.settings.orderUpdates',
    subtitleKey: 'notifications.settings.orderUpdatesDesc',
    defaultEnabled: true,
  },
  {
    category: 'PAYMENT',
    userCanMute: false,
    storage: 'locked',
    preferenceKey: 'paymentNotifications',
    titleKey: 'notifications.settings.paymentConfirmations',
    subtitleKey: 'notifications.settings.paymentReceiptsAndRefund',
    defaultEnabled: true,
  },
  {
    category: 'RESERVATION',
    userCanMute: false,
    storage: 'locked',
    preferenceKey: 'reservationUpdates',
    titleKey: 'notifications.settings.reservationUpdates',
    subtitleKey: 'notifications.settings.tableBookingConfirmationsAnd',
    defaultEnabled: true,
  },
  {
    category: 'QUOTE',
    userCanMute: false,
    storage: 'locked',
    preferenceKey: 'customMealUpdates',
    titleKey: 'notifications.settings.customMealQuotes',
    subtitleKey: 'notifications.settings.customMealQuotesDesc',
    defaultEnabled: true,
  },
  {
    category: 'SECURITY',
    userCanMute: false,
    storage: 'locked',
    preferenceKey: 'securityAlerts',
    titleKey: 'notifications.settings.securityAlerts',
    subtitleKey: 'notifications.settings.securityAlertsDesc',
    defaultEnabled: true,
  },
  {
    category: 'REVIEW',
    userCanMute: true,
    storage: 'notification_preferences',
    preferenceKey: 'ratingReminders',
    titleKey: 'notifications.settings.reviewUpdates',
    subtitleKey: 'notifications.settings.reviewUpdatesDesc',
    defaultEnabled: true,
  },
  {
    category: 'RESTAURANT',
    userCanMute: true,
    storage: 'notification_preferences',
    preferenceKey: 'restaurantMilestones',
    titleKey: 'notifications.settings.restaurantMilestones',
    subtitleKey: 'notifications.settings.restaurantMilestonesDesc',
    defaultEnabled: true,
  },
  {
    category: 'SYSTEM',
    userCanMute: true,
    storage: 'notification_preferences',
    preferenceKey: 'systemAnnouncements',
    titleKey: 'notifications.settings.systemAnnouncements',
    subtitleKey: 'notifications.settings.systemAnnouncementsDesc',
    defaultEnabled: true,
  },
  {
    category: 'PROMOTION',
    userCanMute: true,
    storage: 'marketing_consents',
    preferenceKey: 'offersPromotions',
    titleKey: 'notifications.settings.offersPromotions',
    subtitleKey: 'notifications.settings.dealsCouponsAndNewly',
    defaultEnabled: false,
  },
];

export const MARKETING_CONSENT_POLICY_VERSION = 'v1.0';
export const DEFAULT_QUIET_HOURS_START = '22:00:00';
export const DEFAULT_QUIET_HOURS_END = '07:00:00';
export const QUIET_HOURS_START_OPTIONS = ['21:00:00', '22:00:00', '23:00:00'];
export const QUIET_HOURS_END_OPTIONS = ['06:00:00', '07:00:00', '08:00:00'];
