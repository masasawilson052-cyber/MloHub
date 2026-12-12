import { useState, useEffect, useCallback } from 'react';
import { RealtimeEventEngine } from '../../db/realtime/eventEngine';
import { RealtimeService } from '../../services/RealtimeService';
import { RealtimeStatus } from '../../components/restaurant';
import { createPortalFallbackPoller } from '../../services/realtime/portalFallbackPoller';

export { createPortalFallbackPoller } from '../../services/realtime/portalFallbackPoller';

function mapConnectionToPortalStatus(state: string): RealtimeStatus {
  if (state === 'LIVE') return 'LIVE';
  if (state === 'CONNECTING') return 'CONNECTING';
  if (state === 'RECONNECTING') return 'RECONNECTING';
  return 'OFFLINE';
}

interface UsePortalRealtimeParams {
  restaurantId: string;
  loadRestaurantWorkspace: () => Promise<void>;
  refreshLaunchReadiness: () => Promise<void>;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function usePortalRealtime({
  restaurantId,
  loadRestaurantWorkspace,
  refreshLaunchReadiness,
  showToast,
  t,
}: UsePortalRealtimeParams) {
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(() =>
    mapConnectionToPortalStatus(RealtimeService.getStatus().state)
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const poller = createPortalFallbackPoller({
      onPoll: () => {
        if (isMounted) void loadRestaurantWorkspace();
      },
      graceMs: 15_000,
      intervalMs: 20_000,
    });

    const handleRealtimeEvent = (payload?: any) => {
      if (!isMounted) return;
      void loadRestaurantWorkspace();
      if (payload?.eventType === 'CUSTOM_MEAL_CREATED') {
        showToast({ message: t('portalNewCustomMealToast'), type: 'info' });
      }
      if (
        payload?.action === 'PUBLISHED' ||
        payload?.data?.is_published === true ||
        payload?.data?.launch_status === 'PUBLISHED'
      ) {
        refreshLaunchReadiness().catch(() => {});
        showToast({ message: t('portalStoreApprovedLive'), type: 'success' });
      }
    };

    const unsubscribeStatus = RealtimeService.onStatusChange((status) => {
      if (!isMounted) return;
      const mapped = mapConnectionToPortalStatus(status.state);
      setRealtimeStatus(mapped);
      poller.updateStatus(mapped);
    });

    const unsubscribeResync = RealtimeService.registerResyncCallback(`rest_portal_${restaurantId}`, () => {
      if (isMounted) void loadRestaurantWorkspace();
    });

    const unsubscribeOrders = RealtimeEventEngine.subscribe('orders:*', handleRealtimeEvent);
    const unsubscribeRestaurantUpdates = RealtimeEventEngine.subscribe('restaurants:*', (payload) => {
      if (!payload?.restaurantId || payload.restaurantId === restaurantId) {
        handleRealtimeEvent(payload);
      }
    });
    const unsubscribeCustomMealCreated = RealtimeEventEngine.subscribe('custom_meal_requests', handleRealtimeEvent);
    const unsubscribeRestaurant = RealtimeService.subscribeToRestaurantOrders(restaurantId, () => handleRealtimeEvent());
    const unsubscribeMenu = RealtimeService.subscribeToMenu(restaurantId, () => handleRealtimeEvent());
    const unsubscribeReservations = RealtimeService.subscribeToReservations(restaurantId, () => handleRealtimeEvent());
    const unsubscribeCustomMeals = RealtimeService.subscribeToCustomMeals(restaurantId, () => handleRealtimeEvent());

    return () => {
      isMounted = false;
      poller.stop();
      unsubscribeStatus();
      unsubscribeResync();
      unsubscribeOrders();
      unsubscribeRestaurantUpdates();
      unsubscribeCustomMealCreated();
      unsubscribeRestaurant();
      unsubscribeMenu();
      unsubscribeReservations();
      unsubscribeCustomMeals();
    };
  }, [restaurantId, loadRestaurantWorkspace, refreshLaunchReadiness, showToast, t]);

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
