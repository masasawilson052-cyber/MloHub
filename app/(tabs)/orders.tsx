import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { OrdersScreenSkeleton } from '../../components/ui/ScreenSkeletons';
import { SavedFirstStatusBar } from '../../components/ui/SavedFirstStatusBar';
import { ConnectionNotice } from '../../components/ConnectionNotice';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ShoppingBag } from 'lucide-react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../../components/ui/Button';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { OfflineOrdersBanner } from '../../components/orders/OfflineOrdersBanner';
import { OrderRatingSheet } from '../../components/orders/OrderRatingSheet';
import { PaymentRetryModal } from '../../components/checkout/PaymentRetryModal';
import { InProgressCard } from '../../components/orders/list/InProgressCard';
import { YourUsualRow } from '../../components/orders/list/YourUsualRow';
import { UpcomingTableCard } from '../../components/orders/list/UpcomingTableCard';
import { HistorySection } from '../../components/orders/list/HistorySection';
import { ReorderSheet } from '../../components/orders/list/ReorderSheet';
import { BookingSheet } from '../../components/orders/bookings/BookingSheet';
import { CancelBookingSheet } from '../../components/orders/bookings/CancelBookingSheet';
import { useOrdersList } from '../../components/orders/list/useOrdersList';

export default function OrdersScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const tabInset = useTabBarInset();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const list = useOrdersList(params.bookingId);

  if (!list.isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.centerBox}>
          <View style={styles.emptyTile}>
            <ShoppingBag size={32} color={colors.primary} />
          </View>
          <Text style={styles.emptyTitle}>{t('ordersGuestTitle')}</Text>
          <Button
            title={t('ordersGuestCta')}
            onPress={() => router.push('/auth/phone?returnTo=/(tabs)/orders' as any)}
          />
        </View>
      </SafeAreaView>
    );
  }

  const headerContent = (
    <View style={styles.headerWrap}>
      <Text style={styles.screenTitle}>{t('ordersScreenTitle')}</Text>
      <SavedFirstStatusBar
        isRefreshing={list.isRefreshing}
        savedAt={list.lastUpdated ? list.lastUpdated.getTime() : null}
      />

      {!list.isOnline ? (
        <OfflineOrdersBanner isOnline={false} lastUpdated={list.lastUpdated} />
      ) : null}

      {list.isEmpty ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyTile}>
            <ShoppingBag size={36} color={colors.primary} />
          </View>
          <Text style={styles.emptyTitle}>{t('ordersEmptyTitle')}</Text>
          <Text style={styles.emptyBody}>{t('ordersEmptyBody')}</Text>
          <Button
            title={t('ordersEmptyCta')}
            onPress={() => router.push('/(tabs)' as any)}
          />
        </View>
      ) : (
        <>
          {isDesktop && list.activeOrders.length > 0 && list.usualCandidates.length > 0 ? (
            <View style={styles.sideBySide}>
              <View style={styles.sideCol}>
                <Text style={styles.sectionHeading}>{t('ordersInProgressHeading')}</Text>
                {list.activeOrders.map((ord) => (
                  <InProgressCard
                    key={ord.id}
                    order={ord}
                    onTrack={list.handleTrackOrder}
                    onPayNow={list.setRetryPaymentOrder}
                  />
                ))}
              </View>
              <View style={styles.sideCol}>
                <YourUsualRow
                  candidates={list.usualCandidates}
                  onPressAgain={list.handlePressUsual}
                />
              </View>
            </View>
          ) : (
            <>
              {list.activeOrders.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionHeading}>{t('ordersInProgressHeading')}</Text>
                  {list.activeOrders.map((ord) => (
                    <InProgressCard
                      key={ord.id}
                      order={ord}
                      onTrack={list.handleTrackOrder}
                      onPayNow={list.setRetryPaymentOrder}
                    />
                  ))}
                </View>
              ) : null}

              <YourUsualRow
                candidates={list.usualCandidates}
                onPressAgain={list.handlePressUsual}
              />
            </>
          )}

          {list.upcomingBookings.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionHeading}>{t('ordersUpcomingTableHeading')}</Text>
              {list.upcomingBookings.map((bk) => (
                <UpcomingTableCard
                  key={bk.id}
                  booking={bk}
                  onPress={list.setSelectedBooking}
                />
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ConnectionNotice scope="orders" />
      {list.isLoading && list.historyBuckets.length === 0 && list.activeOrders.length === 0 ? (
        <OrdersScreenSkeleton />
      ) : (
        <FlatList
          data={list.historyBuckets}
          keyExtractor={(item) => item.key}
          contentContainerStyle={[
            styles.listContent,
            isDesktop && styles.listContentDesktop,
            { paddingBottom: tabInset + 24 },
          ]}
          refreshControl={
            <RefreshControl refreshing={list.isRefreshing} onRefresh={list.refreshOrders} />
          }
          ListHeaderComponent={headerContent}
          renderItem={({ item }) => (
            <HistorySection
              buckets={[item]}
              ratedStarsByOrder={list.ratedStarsByOrder}
              isDesktop={isDesktop}
              onPressRow={list.handleTrackOrder}
              onAction={list.handleHistoryAction}
            />
          )}
          onEndReached={list.handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            list.isLoadingMorePast ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : null
          }
        />
      )}

      <ReorderSheet
        visible={Boolean(list.reorderTarget)}
        order={list.reorderTarget?.order ?? null}
        initialPreview={list.reorderTarget?.preview}
        onClose={() => list.setReorderTarget(null)}
      />

      <BookingSheet
        visible={Boolean(list.selectedBooking)}
        booking={list.selectedBooking}
        onClose={() => list.setSelectedBooking(null)}
        onRequestCancel={(bk) => list.setCancelBooking(bk)}
      />

      <CancelBookingSheet
        visible={Boolean(list.cancelBooking)}
        booking={list.cancelBooking}
        isLoading={list.isCancellingBooking}
        onConfirm={() => void list.handleConfirmCancelBooking()}
        onCancel={() => list.setCancelBooking(null)}
      />

      {list.retryPaymentOrder ? (
        <PaymentRetryModal
          visible={Boolean(list.retryPaymentOrder)}
          order={list.retryPaymentOrder}
          onClose={() => list.setRetryPaymentOrder(null)}
          onPaymentSuccess={() => {
            list.setRetryPaymentOrder(null);
            void list.refreshOrders();
          }}
        />
      ) : null}

      <OrderRatingSheet
        visible={Boolean(list.reviewOrder)}
        order={list.reviewOrder}
        onDismissNotNow={() => list.setReviewOrder(null)}
        onSubmitted={(orderId) => {
          list.setRatedStarsByOrder((prev) => ({ ...prev, [orderId]: 5 }));
          list.setReviewOrder(null);
          void list.refreshOrders();
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    listContent: {
      padding: Spacing.md,
      gap: Spacing.lg,
    },
    listContentDesktop: {
      maxWidth: 760,
      width: '100%',
      alignSelf: 'center',
    },
    headerWrap: {
      gap: Spacing.lg,
    },
    screenTitle: {
      ...Typography.displayMedium,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    section: {
      gap: Spacing.sm,
    },
    sectionHeading: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sideBySide: {
      flexDirection: 'row',
      gap: Spacing.md,
      alignItems: 'flex-start',
    },
    sideCol: {
      flex: 1,
      gap: Spacing.sm,
    },
    centerBox: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xl,
      gap: Spacing.md,
    },
    emptyBox: {
      alignItems: 'center',
      paddingVertical: Spacing.xxl,
      gap: Spacing.md,
    },
    emptyTile: {
      width: 72,
      height: 72,
      borderRadius: Radii.xl,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyTitle: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    emptyBody: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
      maxWidth: 320,
    },
    footerLoader: {
      paddingVertical: Spacing.md,
      alignItems: 'center',
    },
  });
