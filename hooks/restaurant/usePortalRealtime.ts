import { useState, useEffect, useCallback } from 'react';
import { RealtimeEventEngine } from '../../db/realtime/eventEngine';
import { RealtimeService } from '../../services/RealtimeService';
import { RealtimeStatus } from '../../components/restaurant';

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
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('LIVE');
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const handleRealtimeEvent = (payload?: any) => {
      if (!isMounted) return;
      loadRestaurantWorkspace();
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
      if (isMounted) {
        setRealtimeStatus(
          status.state === 'LIVE'
            ? 'LIVE'
            : status.state === 'RECONNECTING' || status.state === 'CONNECTING'
            ? 'RECONNECTING'
            : 'OFFLINE'
        );
      }
    });

    const unsubscribeResync = RealtimeService.registerResyncCallback(`rest_portal_${restaurantId}`, () => {
      if (isMounted) loadRestaurantWorkspace();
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
      setRealtimeStatus('LIVE');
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
