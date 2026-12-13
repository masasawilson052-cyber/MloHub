import { useState, useEffect, useCallback, useRef } from 'react';
import { RealtimeService } from '../../services/RealtimeService';
import { RealtimeStatus } from '../../components/restaurant';
import { createPortalFallbackPoller } from '../../services/realtime/portalFallbackPoller';
import { LazyPortalTab } from './usePortalLazyTabs';

export { createPortalFallbackPoller } from '../../services/realtime/portalFallbackPoller';

function mapConnectionToPortalStatus(state: string): RealtimeStatus {
  if (state === 'LIVE') return 'LIVE';
  if (state === 'CONNECTING') return 'CONNECTING';
  if (state === 'RECONNECTING') return 'RECONNECTING';
  return 'OFFLINE';
}

interface UsePortalRealtimeParams {
  restaurantId: string;
  branchId?: string;
  activeTab: string;
  loadRestaurantWorkspace: () => Promise<void>;
  applySingleOrderDelta: (orderId: string) => Promise<void>;
  syncActiveOrdersSince: () => Promise<void>;
  invalidateTab: (tab: LazyPortalTab) => void;
  loadTab: (tab: LazyPortalTab, force?: boolean) => Promise<void>;
  refreshLaunchReadiness: () => Promise<void>;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function usePortalRealtime({
  restaurantId,
  branchId,
  activeTab,
  loadRestaurantWorkspace,
  applySingleOrderDelta,
  syncActiveOrdersSince,
  invalidateTab,
  loadTab,
  refreshLaunchReadiness,
  showToast,
  t,
}: UsePortalRealtimeParams) {
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(() =>
    mapConnectionToPortalStatus(RealtimeService.getStatus().state)
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const applyOrderDeltaRef = useRef(applySingleOrderDelta);
  applyOrderDeltaRef.current = applySingleOrderDelta;
  const syncOrdersSinceRef = useRef(syncActiveOrdersSince);
  syncOrdersSinceRef.current = syncActiveOrdersSince;
  const invalidateTabRef = useRef(invalidateTab);
  invalidateTabRef.current = invalidateTab;
  const loadTabRef = useRef(loadTab);
  loadTabRef.current = loadTab;
  const refreshReadinessRef = useRef(refreshLaunchReadiness);
  refreshReadinessRef.current = refreshLaunchReadiness;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    let isMounted = true;

    // When NOT LIVE, poll ONLY active orders changed since last updated_at every 20s
    const poller = createPortalFallbackPoller({
      onPoll: () => {
        if (isMounted) void syncOrdersSinceRef.current();
      },
      graceMs: 15_000,
      intervalMs: 20_000,
    });

    const unsubscribeStatus = RealtimeService.onStatusChange((status) => {
      if (!isMounted) return;
      const mapped = mapConnectionToPortalStatus(status.state);
      setRealtimeStatus(mapped);
      poller.updateStatus(mapped);
    });

    // After reconnect, fetch ONLY active orders changed since last updated_at
    const unsubscribeResync = RealtimeService.registerResyncCallback(`rest_portal_${restaurantId}`, () => {
      if (isMounted) void syncOrdersSinceRef.current();
    });

    // One filtered channel per table — zero unfiltered orders:* or duplicate listeners
    const unsubscribeOrders = RealtimeService.subscribeToRestaurantOrders(
      restaurantId,
      (event: any) => {
        if (!isMounted) return;
        const orderId = event?.payload?.id || event?.payload?.orderId;
        if (orderId) {
          void applyOrderDeltaRef.current(String(orderId));
        } else {
          void syncOrdersSinceRef.current();
        }
      },
      branchId || undefined
    );

    const unsubscribeMenu = RealtimeService.subscribeToMenu(restaurantId, () => {
      if (!isMounted) return;
      invalidateTabRef.current('menu');
      if (activeTabRef.current === 'menu') {
        void loadTabRef.current('menu', true);
      }
    });

    const unsubscribeReservations = RealtimeService.subscribeToReservations(restaurantId, () => {
      if (!isMounted) return;
      invalidateTabRef.current('reservations');
      if (activeTabRef.current === 'reservations') {
        void loadTabRef.current('reservations', true);
      }
    });

    const unsubscribeCustomMeals = RealtimeService.subscribeToCustomMeals(restaurantId, () => {
      if (!isMounted) return;
      invalidateTabRef.current('custom-meals');
      showToastRef.current({ message: tRef.current('portalNewCustomMealToast'), type: 'info' });
      if (activeTabRef.current === 'custom-meals') {
        void loadTabRef.current('custom-meals', true);
      }
    });

    return () => {
      isMounted = false;
      poller.stop();
      unsubscribeStatus();
      unsubscribeResync();
      unsubscribeOrders();
      unsubscribeMenu();
      unsubscribeReservations();
      unsubscribeCustomMeals();
    };
  }, [restaurantId, branchId]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadRestaurantWorkspace();
      setRealtimeStatus(mapConnectionToPortalStatus(RealtimeService.getStatus().state));
    } catch {
      setRealtimeStatus('OFFLINE');
    } finally {
      setIsRefreshing(false);
    }
  }, [loadRestaurantWorkspace]);

  return {
    realtimeStatus,
    isRefreshing,
    handleRefresh,
  };
}
