import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { WifiOff } from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { authStorage } from '../../lib/authStorage';
import { formatDarTime } from '../../utils/openingStatus';
import { OrderIssueType } from '../../repositories/orderIssues.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../../components/ui/Button';
import { OrderHelpModal } from '../../components/orders/help/OrderHelpModal';
import { TrackingTopBar } from '../../components/tracking/TrackingTopBar';
import { StageIllustration } from '../../components/tracking/StageIllustration';
import { StageProgress } from '../../components/tracking/StageProgress';
import { StageHero } from '../../components/tracking/StageHero';
import { LateCard } from '../../components/tracking/LateCard';
import { TimelineContent, TimelineSheet } from '../../components/tracking/TimelineSheet';
import { OnTheWayView } from '../../components/tracking/OnTheWayView';
import { DeliveredView } from '../../components/tracking/DeliveredView';
import { CancelledView } from '../../components/tracking/CancelledView';
import { NotificationsOffCard } from '../../components/notifications/NotificationsOffCard';
import { OrderDetailsView } from '../../components/orders/details/OrderDetailsView';
import { ReorderSheet } from '../../components/orders/list/ReorderSheet';
import { OrderRatingSheet } from '../../components/orders/OrderRatingSheet';
import { useOrderTracking } from '../../components/tracking/useOrderTracking';
import { resolveTrackingState } from '../../components/tracking/trackingState';

export default function OrderTrackingScreen() {
  const { number, call } = useLocalSearchParams<{ number: string; call?: string }>();
  const orderNumber = String(number || '').trim();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isOnline } = useNetworkStatus();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [timelineOpen, setTimelineOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpIssueType, setHelpIssueType] = useState<OrderIssueType | undefined>(undefined);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const callTriggeredRef = useRef(false);

  useEffect(() => {
    if (authLoading) return;
    if (!orderNumber) {
      router.replace('/(tabs)/orders');
      return;
    }
    if (!user) {
      void authStorage.setItem('PENDING_ORDER_TRACKING', orderNumber).then(() => {
        router.replace(`/auth/phone?returnTo=${encodeURIComponent(`/o/${orderNumber}`)}` as any);
      });
    }
  }, [authLoading, user, orderNumber, router]);

  const {
    order,
    deliveryInfo,
    refundTimeline,
    isLoading,
    isRefreshing,
    lastUpdated,
    nowMs,
    refresh,
  } = useOrderTracking(orderNumber);

  useEffect(() => {
    if (call !== 'rider' || callTriggeredRef.current || !order) return;
    const phone = deliveryInfo?.driverPhoneMasked || order.restaurantContactPhone;
    if (!phone) return;
    callTriggeredRef.current = true;
    void Linking.openURL(`tel:${phone.replace(/[^\d+*#]/g, '')}`).catch(() => {});
  }, [call, order, deliveryInfo?.driverPhoneMasked]);

  const openHelp = (issueType?: OrderIssueType) => {
    setHelpIssueType(issueType);
    setHelpOpen(true);
  };

  if (authLoading || !user || isLoading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>{t('trackingNotFoundTitle')}</Text>
          <Text style={styles.emptyBody}>{t('trackingNotFoundBody')}</Text>
          <Button
            title={t('trackingBackToOrders')}
            onPress={() => router.replace('/(tabs)/orders')}
          />
        </View>
      </SafeAreaView>
    );
  }

  const state = resolveTrackingState(order, deliveryInfo, refundTimeline, nowMs);
  const showDesktopSplit = isDesktop && (state.view === 'COOKING' || state.view === 'ON_THE_WAY');

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <TrackingTopBar
        order={order}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/orders'))}
        onHelp={() => openHelp()}
      />

      {!isOnline ? (
        <View style={styles.offlineBanner}>
          <WifiOff size={15} color={colors.warning} />
          <Text style={styles.offlineText}>
            {t('trackingOfflineLastUpdate').replace(
              '{time}',
              formatDarTime(lastUpdated) || '—'
            )}
          </Text>
        </View>
      ) : null}

      {detailsOpen || state.view === 'DETAILS' ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {detailsOpen && state.view !== 'DETAILS' ? (
            <TouchableOpacity
              style={styles.backToLive}
              onPress={() => setDetailsOpen(false)}
              accessibilityRole="button"
            >
              <Text style={styles.backToLiveText}>{t('commonGoBack')}</Text>
            </TouchableOpacity>
          ) : null}
          <OrderDetailsView
            order={order}
            refundTimeline={refundTimeline}
            onReportProblem={() => openHelp()}
            onReorderThis={() => setReorderOpen(true)}
            onRateIt={() => setRateOpen(true)}
          />
        </ScrollView>
      ) : showDesktopSplit ? (
        <View style={styles.desktopRow}>
          <ScrollView contentContainerStyle={styles.desktopLeft}>
            {state.view === 'ON_THE_WAY' ? (
              <OnTheWayView
                order={order}
                state={state}
                nowMs={nowMs}
                isDesktop={true}
                onSeeAllSteps={() => setTimelineOpen(true)}
                onOpenDetails={() => setDetailsOpen(true)}
              />
            ) : (
              <View style={styles.desktopCookLeft}>
                <StageIllustration
                  stage={
                    order.status === 'ACCEPTED' ||
                    order.status === 'PREPARING' ||
                    order.status === 'READY'
                      ? order.status
                      : 'PENDING'
                  }
                />
                <StageProgress stageIndex={state.stageIndex} isPickup={state.isPickup} />
                {state.late ? (
                  <LateCard
                    order={order}
                    delayMinutes={state.delayMinutes}
                    delayReason={state.delayReason}
                    onOpenLateHelp={() => openHelp('LATE')}
                    onReminded={refresh}
                  />
                ) : null}
                <StageHero
                  order={order}
                  state={state}
                  hideIllustration
                  onSeeAllSteps={() => setTimelineOpen(true)}
                  onOpenDetails={() => setDetailsOpen(true)}
                  onReminded={refresh}
                />
              </View>
            )}
          </ScrollView>

          <ScrollView style={styles.desktopRight} contentContainerStyle={styles.desktopRightInner}>
            <TimelineContent order={order} state={state} />
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} />}
        >
          {state.late && state.view === 'COOKING' ? (
            <LateCard
              order={order}
              delayMinutes={state.delayMinutes}
              delayReason={state.delayReason}
              onOpenLateHelp={() => openHelp('LATE')}
              onReminded={refresh}
            />
          ) : null}

          {state.view === 'COOKING' ? (
            <>
              <StageHero
                order={order}
                state={state}
                onSeeAllSteps={() => setTimelineOpen(true)}
                onOpenDetails={() => setDetailsOpen(true)}
                onReminded={refresh}
              />
              <NotificationsOffCard maskedPhone={order.customerPhone ?? null} />
            </>
          ) : null}

          {state.view === 'ON_THE_WAY' || state.view === 'PICKUP_READY' ? (
            <OnTheWayView
              order={order}
              state={state}
              nowMs={nowMs}
              isDesktop={false}
              onSeeAllSteps={() => setTimelineOpen(true)}
              onOpenDetails={() => setDetailsOpen(true)}
            />
          ) : null}

          {state.view === 'DELIVERED' ? (
            <DeliveredView
              order={order}
              onOpenHelp={() => openHelp()}
              onOpenDetails={() => setDetailsOpen(true)}
            />
          ) : null}

          {state.view === 'CANCELLED' ? (
            <CancelledView
              order={order}
              refundTimeline={state.refundStatus}
              onOpenHelp={() => openHelp()}
            />
          ) : null}
        </ScrollView>
      )}

      <TimelineSheet
        visible={timelineOpen}
        onClose={() => setTimelineOpen(false)}
        order={order}
        state={state}
      />

      <OrderHelpModal
        visible={helpOpen}
        onClose={() => setHelpOpen(false)}
        order={{
          id: order.id,
          orderNumber: order.orderNumber,
          restaurantName: order.restaurantName,
          subtotalTzs: order.subtotalTzs,
          totalTzs: order.totalTzs,
          items: order.items as any,
          userId: user.id,
        }}
        userId={user.id}
        initialIssueType={helpIssueType}
      />

      <ReorderSheet
        visible={reorderOpen}
        order={order}
        onClose={() => setReorderOpen(false)}
      />

      <OrderRatingSheet
        visible={rateOpen}
        order={order}
        onDismissNotNow={() => setRateOpen(false)}
        onSubmitted={() => {
          setRateOpen(false);
          void refresh();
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
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.lg,
      gap: Spacing.md,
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
    },
    offlineBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: colors.warningSoft,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
    },
    offlineText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.warning,
    },
    scrollContent: {
      padding: Spacing.md,
      gap: Spacing.md,
      paddingBottom: Spacing.xxl,
    },
    desktopRow: {
      flex: 1,
      flexDirection: 'row',
    },
    desktopLeft: {
      flex: 1,
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    desktopCookLeft: {
      gap: Spacing.md,
      maxWidth: 680,
      width: '100%',
      alignSelf: 'center',
    },
    desktopRight: {
      width: 400,
      maxWidth: 400,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      backgroundColor: colors.card,
    },
    desktopRightInner: {
      padding: Spacing.lg,
    },
    backToLive: {
      alignSelf: 'flex-start',
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.md,
      backgroundColor: colors.surfaceMuted,
    },
    backToLiveText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
  });
