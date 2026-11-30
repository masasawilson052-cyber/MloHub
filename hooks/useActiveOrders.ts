import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { Order, OrderStatus } from '../types/domain';
import { OrderRepository } from '../repositories/orders.repository';
import { RealtimeService } from '../services/RealtimeService';
import { RealtimeEventEngine } from '../db/realtime/eventEngine';

export const ACTIVE_STATUSES: OrderStatus[] = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
];

export const PAST_STATUSES: OrderStatus[] = [
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
];

// ----------------------------------------------------------------------------
// SINGLETON SHARED REALTIME & CACHE STATE
// Ensures only ONE Supabase Realtime channel is open across Home & Orders screens
// ----------------------------------------------------------------------------
interface SharedOrdersState {
  orders: Order[];
  isLoading: boolean;
  isRefreshing: boolean;
  lastUpdated: Date;
  customerId: string | null;
}

const sharedState: SharedOrdersState = {
  orders: [],
  isLoading: true,
  isRefreshing: false,
  lastUpdated: new Date(),
  customerId: null,
};

const listeners = new Set<(state: SharedOrdersState) => void>();
let realtimeUnsub: (() => void) | null = null;
let eventEngineUnsub: (() => void) | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let isFetching = false;

function notifyListeners() {
  const snapshot = { ...sharedState };
  listeners.forEach((listener) => listener(snapshot));
}

async function fetchOrdersInternal(isBackground = false) {
  if (!sharedState.customerId || isFetching) return;
  isFetching = true;

  if (!isBackground && sharedState.orders.length === 0) {
    sharedState.isLoading = true;
    notifyListeners();
  }

  try {
    const list = await OrderRepository.listOrdersForCustomer(sharedState.customerId);
    sharedState.orders = list;
    sharedState.lastUpdated = new Date();
    managePolling();
  } catch (err: any) {
    console.warn('[useActiveOrders] Failed to load orders:', err?.message || err);
  } finally {
    sharedState.isLoading = false;
    sharedState.isRefreshing = false;
    isFetching = false;
    notifyListeners();
  }
}

function managePolling() {
  const hasActive = sharedState.orders.some((o) => ACTIVE_STATUSES.includes(o.status));
  if (hasActive && listeners.size > 0) {
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        fetchOrdersInternal(true);
      }, 30000); // 30-second active order poll
    }
  } else {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }
}

function initSubscription(customerId: string) {
  if (sharedState.customerId === customerId && realtimeUnsub) {
    return;
  }

  // Cleanup old subscription if customer switched
  cleanupSubscription();

  sharedState.customerId = customerId;
  sharedState.isLoading = true;
  notifyListeners();

  // 1. Initial fetch
  fetchOrdersInternal();

  // 2. Open single Supabase Realtime subscription
  realtimeUnsub = RealtimeService.subscribeToCustomerOrders(customerId, () => {
    fetchOrdersInternal(true);
  });

  // 3. Listen to internal broadcast events (e.g. from local checkout or state machines)
  eventEngineUnsub = RealtimeEventEngine.subscribe('orders', () => {
    fetchOrdersInternal(true);
  });
}

function cleanupSubscription() {
  if (realtimeUnsub) {
    realtimeUnsub();
    realtimeUnsub = null;
  }
  if (eventEngineUnsub) {
    eventEngineUnsub();
    eventEngineUnsub = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  sharedState.customerId = null;
  sharedState.orders = [];
  sharedState.isLoading = false;
  sharedState.isRefreshing = false;
}

export interface UseActiveOrdersResult {
  allOrders: Order[];
  activeOrders: Order[];
  pastOrders: Order[];
  latestActiveOrder: Order | null;
  activeCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  lastUpdated: Date;
  refreshOrders: () => Promise<void>;
  updateOrderOptimistic: (updated: Order) => void;
}

/**
 * Shared hook that provides active and past orders with a single consolidated
 * Realtime channel, foreground refresh, and 30s active polling.
 */
export function useActiveOrders(): UseActiveOrdersResult {
  const { user, isAuthenticated } = useAuth();
  const [state, setState] = useState<SharedOrdersState>({ ...sharedState });
  const appState = useRef(AppState.currentState);

  useEffect(() => {
    // Register listener
    const handleStateChange = (nextState: SharedOrdersState) => {
      setState(nextState);
    };
    listeners.add(handleStateChange);

    // If authenticated, connect shared subscription
    if (isAuthenticated && user?.id) {
      initSubscription(user.id);
    } else if (!isAuthenticated) {
      cleanupSubscription();
      setState({
        orders: [],
        isLoading: false,
        isRefreshing: false,
        lastUpdated: new Date(),
        customerId: null,
      });
    }

    // AppState listener: Refresh when coming to foreground
    const appStateSub = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        if (sharedState.customerId) {
          fetchOrdersInternal(true);
        }
      }
      appState.current = nextAppState;
    });

    return () => {
      listeners.delete(handleStateChange);
      appStateSub.remove();
      if (listeners.size === 0) {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    };
  }, [isAuthenticated, user?.id]);

  const refreshOrders = useCallback(async () => {
    sharedState.isRefreshing = true;
    notifyListeners();
    await fetchOrdersInternal(false);
  }, []);

  const updateOrderOptimistic = useCallback((updated: Order) => {
    sharedState.orders = sharedState.orders.map((o) => (o.id === updated.id ? updated : o));
    sharedState.lastUpdated = new Date();
    notifyListeners();
  }, []);

  const activeOrders = state.orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const pastOrders = state.orders.filter((o) => PAST_STATUSES.includes(o.status));
  const latestActiveOrder = activeOrders.length > 0 ? activeOrders[0] : null;

  return {
    allOrders: state.orders,
    activeOrders,
    pastOrders,
    latestActiveOrder,
    activeCount: activeOrders.length,
    isLoading: state.isLoading,
    isRefreshing: state.isRefreshing,
    lastUpdated: state.lastUpdated,
    refreshOrders,
    updateOrderOptimistic,
  };
}
