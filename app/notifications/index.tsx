import React, { useState, useMemo } from 'react';
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import {
  useNotifications,
  Notification,
  NotificationCategory,
} from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { ScreenState } from '../../components/ui/ScreenState';
import { NotificationCard } from '../../components/notifications/NotificationCard';
import { NotificationFilterTabs, TabItem } from '../../components/notifications/NotificationFilterTabs';
import { NotificationActionModals } from '../../components/notifications/NotificationActionModals';
import { createNotificationStyles } from '../../components/notifications/notificationStyles';

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const styles = createNotificationStyles(colors);
  const router = useRouter();
  const { t, language } = useLanguage();

  const {
    notifications,
    unreadCount,
    isLoading,
    error,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useNotifications();
  const { showToast } = useToast();

  // Active Category Filter Tab
  const [selectedCategory, setSelectedCategory] = useState<NotificationCategory>('all');

  // Interactive Action Modals State
  const [selectedReceiptNotif, setSelectedReceiptNotif] = useState<Notification | null>(null);
  const [selectedReservationNotif, setSelectedReservationNotif] = useState<Notification | null>(null);
  const [selectedRatingNotif, setSelectedRatingNotif] = useState<Notification | null>(null);

  // Category Tabs Configuration
  const categoryTabs: TabItem[] = useMemo(() => [
    {
      id: 'all',
      label: t('notifTabAll'),
      count: notifications.length,
    },
    {
      id: 'order',
      label: t('notifTabOrders'),
      count: notifications.filter((n) => n.category === 'order').length,
    },
    {
      id: 'reservation',
      label: t('notifTabReservations'),
      count: notifications.filter((n) => n.category === 'reservation').length,
    },
    {
      id: 'payment',
      label: t('notifTabPayments'),
      count: notifications.filter((n) => n.category === 'payment').length,
    },
    {
      id: 'offer',
      label: t('notifTabOffers'),
      count: notifications.filter((n) => n.category === 'offer').length,
    },
  ], [notifications, t]);

  // Filtered list based on active tab
  const filteredNotifications = useMemo(() => {
    if (selectedCategory === 'all') return notifications;
    return notifications.filter((n) => n.category === selectedCategory);
  }, [notifications, selectedCategory]);

  // "Today" vs "Earlier" section grouping
  const { todayList, earlierList } = useMemo(() => {
    const today = new Date().toDateString();
    const todayGroup: Notification[] = [];
    const earlierGroup: Notification[] = [];

    for (const notif of filteredNotifications) {
      const d = new Date(notif.createdAt).toDateString();
      if (d === today) {
        todayGroup.push(notif);
      } else {
        earlierGroup.push(notif);
      }
    }

    return { todayList: todayGroup, earlierList: earlierGroup };
  }, [filteredNotifications]);

  // Card click handler: marks as read and routes if order
  const handleCardPress = (notif: Notification) => {
    if (!notif.isRead) {
      markAsRead(notif.id);
    }

    if (notif.category === 'order' || notif.type.startsWith('order') || notif.type.startsWith('ORDER')) {
      const orderParam = notif.data?.orderNumber || notif.data?.orderId;
      if (orderParam) {
        router.push(`/(tabs)/orders?order=${orderParam}` as any);
        return;
      }
    }

    handleActionPress(notif);
  };

  // Action button click handler
  const handleActionPress = (notif: Notification) => {
    if (!notif.isRead) markAsRead(notif.id);

    if (notif.actionType === 'view_receipt') {
      setSelectedReceiptNotif(notif);
    } else if (notif.actionType === 'view_reservation') {
      setSelectedReservationNotif(notif);
    } else if (notif.actionType === 'rate_order') {
      setSelectedRatingNotif(notif);
    } else if (notif.actionRoute) {
      router.push(notif.actionRoute as any);
    }
  };

  const handleRatingSubmit = (stars: number, _comment: string) => {
    setSelectedRatingNotif(null);
    showToast(
      language === 'sw'
        ? `Asante! Tathmini yako ya nyota ${stars} imepokelewa.`
        : `Thank you! Your ${stars}-star rating has been submitted.`,
      'success'
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={styles.headerTitleWrap}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {language === 'sw' ? 'Taarifa' : 'Notifications'}
          </Text>
          {unreadCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.headerActions}>
          {unreadCount > 0 && (
            <TouchableOpacity onPress={() => markAllAsRead()} activeOpacity={0.7}>
              <Text style={styles.markAllText}>
                {language === 'sw' ? 'Soma Zote' : 'Mark all read'}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.push('/notifications/settings' as any)}
            activeOpacity={0.7}
          >
            <Ionicons name="settings-outline" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Category Filter Tabs */}
      <NotificationFilterTabs
        tabs={categoryTabs}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
      />

      {/* Notification Lists with Today & Earlier Grouping */}
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        <ScreenState
          variant="notifications"
          isLoading={isLoading && notifications.length === 0}
          error={notifications.length === 0 ? error : null}
          isEmpty={filteredNotifications.length === 0}
          hasData={filteredNotifications.length > 0}
          onRetry={refreshNotifications}
          emptyIcon="notifications-off-outline"
          emptyTitle={language === 'sw' ? 'Hakuna Taarifa Bado' : 'No Notifications Yet'}
          emptyMessage={
            language === 'sw'
              ? 'Utapata taarifa hapa oda yako inaposafirishwa au iko tayari.'
              : 'You will receive updates here when your order is confirmed, prepared, and ready.'
          }
          emptyActionTitle={language === 'sw' ? 'Tafuta chakula' : 'Find food'}
          onEmptyAction={() => router.push('/(tabs)')}
        >
          <>
            {todayList.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>
                  {language === 'sw' ? 'Leo' : 'Today'}
                </Text>
                {todayList.map((notif) => (
                  <NotificationCard
                    key={notif.id}
                    notification={notif}
                    onPress={handleCardPress}
                    onDelete={deleteNotification}
                    onActionPress={handleActionPress}
                  />
                ))}
              </>
            )}

            {earlierList.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>
                  {language === 'sw' ? 'Zilizopita' : 'Earlier'}
                </Text>
                {earlierList.map((notif) => (
                  <NotificationCard
                    key={notif.id}
                    notification={notif}
                    onPress={handleCardPress}
                    onDelete={deleteNotification}
                    onActionPress={handleActionPress}
                  />
                ))}
              </>
            )}
          </>
        </ScreenState>
      </ScrollView>

      {/* Action Modals */}
      <NotificationActionModals
        receiptNotif={selectedReceiptNotif}
        onCloseReceipt={() => setSelectedReceiptNotif(null)}
        reservationNotif={selectedReservationNotif}
        onCloseReservation={() => setSelectedReservationNotif(null)}
        ratingNotif={selectedRatingNotif}
        onCloseRating={() => setSelectedRatingNotif(null)}
        onSubmitRating={handleRatingSubmit}
      />
    </SafeAreaView>
  );
}
