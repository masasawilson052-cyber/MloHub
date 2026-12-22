import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Order } from '../../../types/domain';
import { useAuth } from '../../../context/AuthContext';
import { useMloHubDB } from '../../../context/DbContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { useActiveOrders } from '../../../hooks/useActiveOrders';
import { useNetworkStatus } from '../../../hooks/useNetworkStatus';
import { authStorage } from '../../../lib/authStorage';
import { checkAndRequestCompletedOrderReview } from '../../../lib/storeReviewPrompt';
import { subscribeActiveOrderRefresh } from '../../../utils/activeOrderScreen';
import { ReorderServerPreview } from '../../../services/cart/reorderOrder';
import { groupOrdersByMonth } from './groupOrdersByMonth';
import { UsualOrderCandidate, findUsualOrders } from './findUsualOrders';
import { HistoryActionKind } from './historyActions';
import { TableBookingItem } from './UpcomingTableCard';
import { buildCancelBookingCopy } from '../bookings/CancelBookingSheet';

const UPCOMING_BOOKING_STATUSES = new Set([
  'pending',
  'pending_restaurant_approval',
  'awaiting_deposit',
  'confirmed',
  'seated',
]);

export function useOrdersList(initialBookingId?: string) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { isOnline } = useNetworkStatus();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const { reservations, cancelReservation } = useMloHubDB();
  const {
    allOrders,
    activeOrders,
    pastOrders,
    hasMorePastOrders,
    isLoading,
    isRefreshing,
    isLoadingMorePast,
    error,
    lastUpdated,
    refreshOrders,
    loadMorePastOrders,
  } = useActiveOrders();

  const [reorderTarget, setReorderTarget] = useState<{
    order: Order;
    preview?: ReorderServerPreview | null;
  } | null>(null);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [retryPaymentOrder, setRetryPaymentOrder] = useState<Order | null>(null);
  const [selectedBooking, setSelectedBooking] = useState<TableBookingItem | null>(null);
  const [cancelBooking, setCancelBooking] = useState<TableBookingItem | null>(null);
  const [isCancellingBooking, setIsCancellingBooking] = useState(false);
  const [ratedStarsByOrder, setRatedStarsByOrder] = useState<Record<string, number>>({});

  useEffect(() => {
    checkAndRequestCompletedOrderReview({
      isAuthenticated,
      activeOrders,
      pastOrders,
      storage: authStorage,
    });
  }, [isAuthenticated, activeOrders, pastOrders]);

  useEffect(
    () => subscribeActiveOrderRefresh(() => void refreshOrders()),
    [refreshOrders]
  );

  const mappedBookings: TableBookingItem[] = useMemo(
    () =>
      (reservations || []).map((r: any) => ({
        id: r.id,
        restaurantId: r.restaurantId || r.restaurant_id || '',
        restaurantName: r.restaurantName || r.restaurant_name,
        restaurantAddress: r.restaurantAddress,
        restaurantPhone: r.restaurantPhone,
        restaurantLat: r.restaurantLat,
        restaurantLng: r.restaurantLng,
        reservationDate: r.reservationDate || r.reservation_date || '',
        reservationTime: r.reservationTime || r.reservation_time || '',
        partySize: r.partySize || r.party_size || 2,
        status: r.status || 'pending',
        isDepositPaid: Boolean(r.isDepositPaid),
        depositAmountTzs: Number(r.depositAmountTzs || 0),
        depositPaymentMethod: r.depositPaymentMethod,
      })),
    [reservations]
  );

  useEffect(() => {
    if (!initialBookingId || mappedBookings.length === 0) return;
    const match = mappedBookings.find((b) => b.id === initialBookingId);
    if (match) setSelectedBooking(match);
  }, [initialBookingId, mappedBookings]);

  const upcomingBookings = useMemo(
    () =>
      mappedBookings.filter((b) =>
        UPCOMING_BOOKING_STATUSES.has((b.status || '').toLowerCase())
      ),
    [mappedBookings]
  );

  const usualCandidates = useMemo(() => findUsualOrders(allOrders), [allOrders]);

  const historyBuckets = useMemo(
    () =>
      groupOrdersByMonth(
        pastOrders,
        (o) => o.completedAt || o.cancelledAt || o.createdAt,
        t
      ),
    [pastOrders, t]
  );

  const handleTrackOrder = useCallback(
    (order: Order) => {
      router.push(`/o/${encodeURIComponent(order.orderNumber)}` as any);
    },
    [router]
  );

  const handleHistoryAction = useCallback(
    (action: HistoryActionKind, order: Order) => {
      if (action === 'REORDER' || action === 'ORDER_AGAIN') {
        setReorderTarget({ order });
      } else if (action === 'RATE_IT') {
        setReviewOrder(order);
      } else {
        router.push(`/o/${encodeURIComponent(order.orderNumber)}` as any);
      }
    },
    [router]
  );

  const handlePressUsual = useCallback(
    (cand: UsualOrderCandidate, preview?: ReorderServerPreview) => {
      setReorderTarget({ order: cand.sampleOrder, preview: preview ?? null });
    },
    []
  );

  const handleConfirmCancelBooking = useCallback(async () => {
    if (!cancelBooking || isCancellingBooking) return;
    setIsCancellingBooking(true);
    try {
      await cancelReservation(cancelBooking.id);
      showToast(buildCancelBookingCopy(cancelBooking, t), 'info');
      setCancelBooking(null);
      setSelectedBooking(null);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : t('commonErrorDefault'), 'error');
    } finally {
      setIsCancellingBooking(false);
    }
  }, [cancelBooking, isCancellingBooking, cancelReservation, showToast, t]);

  const handleLoadMore = useCallback(() => {
    if (hasMorePastOrders && !isLoadingMorePast) {
      void loadMorePastOrders();
    }
  }, [hasMorePastOrders, isLoadingMorePast, loadMorePastOrders]);

  const isEmpty =
    !isLoading &&
    activeOrders.length === 0 &&
    pastOrders.length === 0 &&
    upcomingBookings.length === 0;

  return {
    isAuthenticated,
    isOnline,
    isLoading,
    isRefreshing,
    isLoadingMorePast,
    hasMorePastOrders,
    error,
    lastUpdated,
    activeOrders,
    usualCandidates,
    upcomingBookings,
    historyBuckets,
    isEmpty,
    ratedStarsByOrder,
    setRatedStarsByOrder,
    reorderTarget,
    setReorderTarget,
    reviewOrder,
    setReviewOrder,
    retryPaymentOrder,
    setRetryPaymentOrder,
    selectedBooking,
    setSelectedBooking,
    cancelBooking,
    setCancelBooking,
    isCancellingBooking,
    refreshOrders,
    handleTrackOrder,
    handleHistoryAction,
    handlePressUsual,
    handleConfirmCancelBooking,
    handleLoadMore,
  };
}
