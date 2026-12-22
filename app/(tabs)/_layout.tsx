import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Tabs, useSegments } from 'expo-router';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { PlatformAnnouncementBanner } from '../../components/announcements/PlatformAnnouncementBanner';
import { CustomerCartHost } from '../../components/cart/CustomerCartHost';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';
import { CustomerLegalNoticeHost } from '../../components/legal/CustomerLegalNoticeHost';
import { AdminPreviewBanner } from '../../components/navigation/AdminPreviewBanner';
import { CustomerDesktopNav } from '../../components/navigation/CustomerDesktopNav';
import { FloatingTabBar } from '../../components/navigation/FloatingTabBar';
import { TabBarAccessoryProvider } from '../../components/navigation/TabBarAccessoryContext';
import { CompletedOrderRatingHost } from '../../components/orders/CompletedOrderRatingHost';
import { CustomerProviders } from '../../components/providers/CustomerProviders';

export const ErrorBoundary = createRouteErrorBoundary('tabs');

function TabLayoutInner() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { width } = useWindowDimensions();
  const segments = useSegments();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const activeTab = (segments as readonly string[])[1] ?? 'index';
  const isCommerceTab =
    activeTab === 'index' || activeTab === 'explore' || activeTab === 'custom';

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      <AdminPreviewBanner />
      <PlatformAnnouncementBanner audience="CUSTOMERS" language={language === 'sw' ? 'sw' : 'en'} />
      {isDesktop ? <CustomerDesktopNav /> : null}
      <View style={styles.tabsWrapper}>
        <Tabs
          tabBar={(props) => <FloatingTabBar {...props} />}
          screenOptions={{
            headerShown: false,
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: t('tabHomeLabel'),
            }}
          />
          <Tabs.Screen
            name="explore"
            options={{
              title: t('tabSearchLabel'),
            }}
          />
          <Tabs.Screen
            name="orders"
            options={{
              title: t('tabOrders'),
            }}
          />
          <Tabs.Screen
            name="profile"
            options={{
              title: t('tabProfile'),
            }}
          />
          <Tabs.Screen
            name="custom"
            options={{
              title: t('tabCustom'),
              href: null,
            }}
          />
          <Tabs.Screen
            name="bookings"
            options={{
              title: t('tabBookings'),
              href: null,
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
      <TabBarAccessoryProvider>
        <TabLayoutInner />
      </TabBarAccessoryProvider>
    </CustomerProviders>
  );
}

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    tabsWrapper: {
      flex: 1,
      position: 'relative',
    },
  });
