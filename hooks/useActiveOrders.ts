import { log } from '../lib/log';
import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { Order, OrderStatus } from '../types/domain';
import {
  OrderRepository,
  ORDER_HISTORY_PAGE_SIZE,
} from '../repositories/orders.repository';
import { RealtimeService } from '../services/RealtimeService';
import { RealtimeEventEngine } from '../db/realtime/eventEngine';
import { authStorage } from '../lib/authStorage';

const ORDERS_CACHE_PREFIX = 'MLOHUB_ORDERS_CACHE:';

async function saveOrdersCache(
  customerId: string,
  activeOrders: Order[],
  pastOrders: Order[],
  lastUpdated: Date
): Promise<void> {
  try {
    await authStorage.setItem(
      `${ORDERS_CACHE_PREFIX}${customerId}`,
      JSON.stringify({ activeOrders, pastOrders, lastUpdated: lastUpdated.toISOString() })
    );
  } catch {
    // non-fatal
  }
}

async function loadOrdersCache(customerId: string): Promise<{
  activeOrders: Order[];
  pastOrders: Order[];
  lastUpdated: Date;
} | null> {
  try {
    const raw = await authStorage.getItem(`${ORDERS_CACHE_PREFIX}${customerId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      activeOrders?: Order[];
      pastOrders?: Order[];
      lastUpdated?: string;
    };
    return {
      activeOrders: Array.isArray(parsed.activeOrders) ? parsed.activeOrders : [],
      pastOrders: Array.isArray(parsed.pastOrders) ? parsed.pastOrders : [],
      lastUpdated: parsed.lastUpdated ? new Date(parsed.lastUpdated) : new Date(),
    };
  } catch {
    return null;
  }
}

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
  activeOrders: Order[];
  pastOrders: Order[];
  hasMorePastOrders: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingMorePast: boolean;
  error: string | null;
  lastUpdated: Date;
  customerId: string | null;
}

const sharedState: SharedOrdersState = {
  activeOrders: [],
  pastOrders: [],
  hasMorePastOrders: false,
  isLoading: true,
  isRefreshing: false,
  isLoadingMorePast: false,
  error: null,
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

function mergeUniqueOrders(existing: Order[], incoming: Order[]): Order[] {
  const seen = new Set<string>();
  const merged: Order[] = [];
  for (const item of [...existing, ...incoming]) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

async function fetchOrdersInternal(isBackground = false) {
  if (!sharedState.customerId || isFetching) return;
  isFetching = true;

  const currentCount = sharedState.activeOrders.length + sharedState.pastOrders.length;
  if (!isBackground && currentCount === 0) {
    sharedState.isLoading = true;
    sharedState.error = null;
    notifyListeners();
  }

  try {
    const loadedPastCount = Math.max(ORDER_HISTORY_PAGE_SIZE, sharedState.pastOrders.length);
    const [activeList, pastPage] = await Promise.all([
      OrderRepository.listActiveOrdersForCustomer(sharedState.customerId),
      OrderRepository.listPastOrdersForCustomerPage(sharedState.customerId, {
        limit: loadedPastCount,
        offset: 0,
      }),
    ]);

    sharedState.activeOrders = activeList;
    sharedState.pastOrders = pastPage.orders;
    sharedState.hasMorePastOrders = pastPage.hasMore;
    sharedState.error = null;
    sharedState.lastUpdated = new Date();
    void saveOrdersCache(sharedState.customerId, activeList, pastPage.orders, sharedState.lastUpdated);
    managePolling();
  } catch (err: any) {
    const message = err?.message || 'Could not load your orders.';
    log.warn('[useActiveOrders] Failed to load orders:', message);
    sharedState.error = message;
  } finally {
    sharedState.isLoading = false;
    sharedState.isRefreshing = false;
    isFetching = false;
    notifyListeners();
  }
}

async function loadMorePastOrdersInternal() {
  if (
    !sharedState.customerId ||
    sharedState.isLoadingMorePast ||
    !sharedState.hasMorePastOrders
  ) {
    return;
  }
  sharedState.isLoadingMorePast = true;
  notifyListeners();

  try {
    const page = await OrderRepository.listPastOrdersForCustomerPage(sharedState.customerId, {
      limit: ORDER_HISTORY_PAGE_SIZE,
      offset: sharedState.pastOrders.length,
    });
    sharedState.pastOrders = mergeUniqueOrders(sharedState.pastOrders, page.orders);
    sharedState.hasMorePastOrders = page.hasMore;
  } catch (err: any) {
    log.warn('[useActiveOrders] Failed to load more past orders:', err?.message || err);
    throw err;
  } finally {
    sharedState.isLoadingMorePast = false;
    notifyListeners();
  }
}

function managePolling() {
  const hasActive = sharedState.activeOrders.length > 0;
  if (hasActive && listeners.size > 0) {
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        fetchOrdersInternal(true);
      }, 30000);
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

  cleanupSubscription();

  sharedState.customerId = customerId;
  sharedState.isLoading = true;
  sharedState.error = null;
  notifyListeners();

  void loadOrdersCache(customerId).then((cached) => {
    if (
      cached &&
      sharedState.customerId === customerId &&
      sharedState.activeOrders.length === 0 &&
      sharedState.pastOrders.length === 0
    ) {
      sharedState.activeOrders = cached.activeOrders;
      sharedState.pastOrders = cached.pastOrders;
      sharedState.lastUpdated = cached.lastUpdated;
      sharedState.isLoading = false;
      notifyListeners();
    }
  });

  fetchOrdersInternal();

  realtimeUnsub = RealtimeService.subscribeToCustomerOrders(customerId, () => {
    fetchOrdersInternal(true);
  });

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
  sharedState.activeOrders = [];
  sharedState.pastOrders = [];
  sharedState.hasMorePastOrders = false;
  sharedState.isLoading = false;
  sharedState.isRefreshing = false;
  sharedState.isLoadingMorePast = false;
  sharedState.error = null;
}

export interface UseActiveOrdersResult {
  allOrders: Order[];
  activeOrders: Order[];
  pastOrders: Order[];
  latestActiveOrder: Order | null;
  activeCount: number;
  hasMorePastOrders: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingMorePast: boolean;
  error: string | null;
  lastUpdated: Date;
  refreshOrders: () => Promise<void>;
  loadMorePastOrders: () => Promise<void>;
  updateOrderOptimistic: (updated: Order) => void;
}

export function useActiveOrders(): UseActiveOrdersResult {
  const { user, isAuthenticated } = useAuth();
  const [state, setState] = useState<SharedOrdersState>({ ...sharedState });
  const appState = useRef(AppState.currentState);

  useEffect(() => {
    const handleStateChange = (nextState: SharedOrdersState) => {
      setState(nextState);
    };
    listeners.add(handleStateChange);

    if (isAuthenticated && user?.id) {
      initSubscription(user.id);
    } else if (!isAuthenticated) {
      cleanupSubscription();
      setState({
        activeOrders: [],
        pastOrders: [],
        hasMorePastOrders: false,
        isLoading: false,
        isRefreshing: false,
        isLoadingMorePast: false,
        error: null,
        lastUpdated: new Date(),
        customerId: null,
      });
    }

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
      if (listeners.size === 0 && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
  }, [isAuthenticated, user?.id]);

  const refreshOrders = useCallback(async () => {
    sharedState.isRefreshing = true;
    sharedState.error = null;
    notifyListeners();
    await fetchOrdersInternal(false);
  }, []);

  const loadMorePastOrders = useCallback(async () => {
    await loadMorePastOrdersInternal();
  }, []);

  const updateOrderOptimistic = useCallback((updated: Order) => {
    const isNowActive = ACTIVE_STATUSES.includes(updated.status);
    sharedState.activeOrders = sharedState.activeOrders.filter((o) => o.id !== updated.id);
    sharedState.pastOrders = sharedState.pastOrders.filter((o) => o.id !== updated.id);
    if (isNowActive) {
      sharedState.activeOrders = [updated, ...sharedState.activeOrders];
    } else {
      sharedState.pastOrders = [updated, ...sharedState.pastOrders];
    }
    sharedState.lastUpdated = new Date();
    notifyListeners();
  }, []);

  const allOrders = mergeUniqueOrders(state.activeOrders, state.pastOrders);
  const latestActiveOrder = state.activeOrders.length > 0 ? state.activeOrders[0] : null;

  return {
    allOrders,
    activeOrders: state.activeOrders,
    pastOrders: state.pastOrders,
    latestActiveOrder,
    activeCount: state.activeOrders.length,
    hasMorePastOrders: state.hasMorePastOrders,
    isLoading: state.isLoading,
    isRefreshing: state.isRefreshing,
    isLoadingMorePast: state.isLoadingMorePast,
    error: state.error,
    lastUpdated: state.lastUpdated,
    refreshOrders,
    loadMorePastOrders,
    updateOrderOptimistic,
  };
}
