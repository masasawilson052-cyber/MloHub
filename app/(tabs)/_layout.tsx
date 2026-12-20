import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import { Tabs, useSegments } from 'expo-router';
import React from 'react';
import { Platform, View, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useNotifications } from '../../context/NotificationContext';
import { AdminPreviewBanner } from '../../components/navigation/AdminPreviewBanner';
import { PlatformAnnouncementBanner } from '../../components/announcements/PlatformAnnouncementBanner';
import { CustomerDesktopNav } from '../../components/navigation/CustomerDesktopNav';
import { ThemeQuickSwitcher } from '../../components/theme/ThemeQuickSwitcher';
import { CustomerCartHost } from '../../components/cart/CustomerCartHost';
import { CompletedOrderRatingHost } from '../../components/orders/CompletedOrderRatingHost';
import { CustomerLegalNoticeHost } from '../../components/legal/CustomerLegalNoticeHost';
import { Spacing } from '../../constants/theme';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';

import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';
import { CustomerProviders } from '../../components/providers/CustomerProviders';
import { getCustomerTabVisibility, useFeatureFlag } from '../../lib/featureFlags';

export const ErrorBoundary = createRouteErrorBoundary('tabs');

function TabLayoutInner() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { unreadCount } = useNotifications();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const activeTab = (segments as readonly string[])[1] ?? 'index';
  const showCustomMeals = useFeatureFlag('custom_meals');
  const showReservations = useFeatureFlag('reservations');
  const { customHref, bookingsHref } = getCustomerTabVisibility({
    customMeals: showCustomMeals,
    reservations: showReservations,
  });
  const isCommerceTab =
    activeTab === 'index' || activeTab === 'explore' || activeTab === 'custom';

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      <AdminPreviewBanner />
      <PlatformAnnouncementBanner audience="CUSTOMERS" language={language === 'sw' ? 'sw' : 'en'} />
      {isDesktop && <CustomerDesktopNav />}
      <View style={styles.tabsWrapper}>
        {!isDesktop && (
          <View
            pointerEvents="box-none"
            style={[
              styles.mobileTopRightThemeSlot,
              { top: insets.top + 10 },
            ]}
          >
            <ThemeQuickSwitcher compact />
          </View>
        )}
        <Tabs
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: {
              display: isDesktop ? 'none' : 'flex',
              backgroundColor: colors.topbarBackground,
              borderTopColor: colors.border,
              height: Platform.select({ ios: 88, default: 68 }),
              paddingBottom: Platform.select({ ios: 28, default: 10 }),
              paddingTop: 8,
            },
            tabBarLabelStyle: {
              fontSize: Typography.caption.fontSize,
              fontWeight: '700',
              letterSpacing: 0.2,
            },
          }}
        >

        <Tabs.Screen
          name="index"
          options={{
            title: t('tabHomeLabel'),
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'home' : 'home-outline'} size={22} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="explore"
          options={{
            title: t('tabSearchLabel'),
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'search' : 'search-outline'} size={22} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="orders"
          options={{
            title: t('tabOrders'),
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'receipt' : 'receipt-outline'} size={22} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: t('tabProfile'),
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'person' : 'person-outline'} size={22} color={color} />
            ),
            tabBarBadge: unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : undefined,
          }}
        />
        <Tabs.Screen
          name="custom"
          options={{
            title: t('tabCustom'),
            href: customHref,
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'sparkles' : 'sparkles-outline'} size={22} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="bookings"
          options={{
            title: t('tabBookings'),
            href: bookingsHref,
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'calendar' : 'calendar-outline'} size={22} color={color} />
            ),
          }}
        />
        </Tabs>
        <CustomerCartHost showWhenEmpty={isCommerceTab} />
        <CompletedOrderRatingHost />
        <CustomerLegalNoticeHost />
      </View>
    </View>
  );
}

export default function TabLayout() {
  return (
    <CustomerProviders>
      <TabLayoutInner />
    </CustomerProviders>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
  },
  tabsWrapper: {
    flex: 1,
    position: 'relative',
  },
  mobileTopRightThemeSlot: {
    position: 'absolute',
    right: Spacing.lg,
    zIndex: 1200,
    alignItems: 'flex-end',
  },
});

