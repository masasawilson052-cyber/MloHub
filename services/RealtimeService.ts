import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from './supabase';
import {
  RealtimeConnectionState,
  RealtimeConnectionStatus,
  CanonicalRealtimeEvent,
  RealtimeEventHandler,
  OrderRealtimePayload,
  MenuRealtimePayload,
  ReservationRealtimePayload,
  CustomMealRealtimePayload,
  NotificationRealtimePayload,
} from '../types/realtime';
import {
  RealtimeConnectionMonitor,
  RealtimeSocketClientLike,
  TimerProvider,
} from './realtime/connectionMonitor';
import {
  RealtimeChannelManager,
  RealtimeChannelClientLike,
  TableSubscriptionConfig,
} from './realtime/channelManager';

export interface RealtimeServiceDeps {
  client?: RealtimeSocketClientLike & RealtimeChannelClientLike;
  isConfigured?: () => boolean;
  timers?: TimerProvider;
  attachGlobalListeners?: boolean;
}

const DEFAULT_TIMERS: TimerProvider = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

export class RealtimeServiceImpl {
  private connectionState: RealtimeConnectionState = 'CONNECTING';
  private lastError?: string;
  private statusListeners: Set<(status: RealtimeConnectionStatus) => void> = new Set();
  private listenersByTopic: Map<string, Map<string, RealtimeEventHandler<any>>> = new Map();
  private tableConfigs = new Map<string, TableSubscriptionConfig>();
  private resyncCallbacks: Map<string, () => Promise<void> | void> = new Map();

  private currentUserId: string | null = null;
  private currentRestaurantId: string | null = null;

  private readonly checkConfigured: () => boolean;
  private readonly monitor: RealtimeConnectionMonitor;
  private readonly channels: RealtimeChannelManager;

  constructor(deps: RealtimeServiceDeps = {}) {
    const client = (deps.client || supabase) as RealtimeSocketClientLike & RealtimeChannelClientLike;
    const timers = deps.timers || DEFAULT_TIMERS;
    this.checkConfigured = deps.isConfigured || isSupabaseConfigured;

    this.monitor = new RealtimeConnectionMonitor(client, timers, {
      onStateChanged: () => this.recomputeConnectionState(),
      onForegroundRecover: () => this.handleForegroundRecover(),
      onOfflineChanged: (offline) => this.setOffline(offline),
    });

    this.channels = new RealtimeChannelManager(client, timers, {
      onPostgresChange: (topic, payload) => this.handlePostgresChange(topic, payload),
      onChannelSubscribed: () => {
        this.monitor.markSocketAliveFromChannel();
        this.recomputeConnectionState();
      },
      onChannelDegraded: (_topic, reason) => {
        this.monitor.markDrop();
        this.recomputeConnectionState(reason);
      },
    });

    // Static web export must not create sockets or timers.
    const isNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
    if (!deps.client && this.checkConfigured() && typeof window === 'undefined' && !isNative) {
      return;
    }

    if (!this.checkConfigured()) {
      this.connectionState = 'LIVE';
      return;
    }

    this.connectionState = 'CONNECTING';
    this.monitor.start(deps.attachGlobalListeners ?? !deps.client);
  }

  private setConnectionState(newState: RealtimeConnectionState, error?: string) {
    if (this.connectionState === newState && !error) return;
    this.connectionState = newState;
    this.lastError = error;

    const status = this.getStatus();
    if (error) status.error = error;
    this.statusListeners.forEach((cb) => {
      try {
        cb(status);
      } catch (err) {
        log.error('[RealtimeService] Error notifying status listener:', err);
      }
    });
  }

  private recomputeConnectionState(error?: string) {
    if (!this.checkConfigured()) {
      this.setConnectionState(this.monitor.getIsOffline() ? 'OFFLINE' : 'LIVE');
      return;
    }

    if (this.monitor.getIsOffline()) {
      this.setConnectionState('OFFLINE');
      return;
    }

    const healthy = this.monitor.isSocketHealthy() && this.channels.allSubscribed();
    if (healthy) {
      const shouldResync = this.monitor.consumeDropFlag();
      this.setConnectionState('LIVE');
      if (shouldResync) {
        void this.executeResync();
      }
      return;
    }

    if (this.monitor.hasDropped() || this.channels.hasDegradedChannel()) {
      this.setConnectionState('RECONNECTING', error);
    } else {
      this.setConnectionState('CONNECTING');
    }
  }

  private handleForegroundRecover() {
    if (!this.checkConfigured() || this.monitor.getIsOffline()) return;
    this.monitor.ensureConnected();
    void this.executeResync();
  }

  public getStatus(): RealtimeConnectionStatus {
    return {
      state: this.connectionState,
      connectedAt: this.connectionState === 'LIVE' ? new Date().toISOString() : undefined,
      reconnectAttempts: this.monitor.getReconnectAttempts(),
      activeChannelsCount: this.channels.getActiveCount(),
      ...(this.lastError ? { error: this.lastError } : {}),
    };
  }

  public onStatusChange(callback: (status: RealtimeConnectionStatus) => void): () => void {
    this.statusListeners.add(callback);
    callback(this.getStatus());
    return () => this.statusListeners.delete(callback);
  }

  public reconnect() {
    if (!this.checkConfigured()) {
      this.monitor.setOffline(false);
      this.setConnectionState('LIVE');
      void this.executeResync();
      return;
    }
    this.monitor.markDrop();
    this.setConnectionState('RECONNECTING');
    this.monitor.ensureConnected();
    this.channels.recreateAll(this.tableConfigs);
  }

  public setOffline(offline: boolean) {
    if (!this.checkConfigured()) {
      this.monitor.setOffline(offline);
      this.setConnectionState(offline ? 'OFFLINE' : 'LIVE');
      if (!offline) void this.executeResync();
      return;
    }
    this.monitor.setOffline(offline);
  }

  public bindAuthSession(userId: string | null, activeRestaurantId?: string | null) {
    const userChanged = this.currentUserId !== userId;
    const workspaceChanged = this.currentRestaurantId !== activeRestaurantId;
    if (!userChanged && !workspaceChanged) return;

    // On sign-out, remove every active channel cleanly via removeChannel
    if (userId === null) {
      this.channels.removeAll();
      this.listenersByTopic.clear();
      this.tableConfigs.clear();
      this.currentUserId = null;
      this.currentRestaurantId = null;
      return;
    }

    if (userChanged) {
      this.removeTopicsByPrefix('orders:customer:');
      this.removeTopicsByPrefix('notifications:');
    }
    if (workspaceChanged) {
      this.removeTopicsByPrefix('orders:restaurant:');
    }

    this.currentUserId = userId;
    this.currentRestaurantId = activeRestaurantId || null;

    if (this.connectionState === 'LIVE') {
      void this.executeResync();
    }
  }

  private removeTopicsByPrefix(prefix: string) {
    this.channels.removeByPrefix(prefix);
    for (const topic of Array.from(this.listenersByTopic.keys())) {
      if (topic.startsWith(prefix)) {
        this.listenersByTopic.delete(topic);
        this.tableConfigs.delete(topic);
        this.resyncCallbacks.delete(topic);
      }
    }
  }

  public registerResyncCallback(topic: string, callback: () => Promise<void> | void): () => void {
    this.resyncCallbacks.set(topic, callback);
    return () => this.resyncCallbacks.delete(topic);
  }

  public async executeResync() {
    const promises: Promise<any>[] = [];
    this.resyncCallbacks.forEach((cb) => {
      try {
        const res = cb();
        if (res instanceof Promise) promises.push(res);
      } catch (e) {
        log.error('[RealtimeService] Resync callback error:', e);
      }
    });
    if (promises.length > 0) {
      await Promise.allSettled(promises);
    }
  }

  public subscribe<T = any>(
    topic: string,
    handler: RealtimeEventHandler<T>,
    tableConfig?: TableSubscriptionConfig
  ): () => void {
    if (!this.listenersByTopic.has(topic)) {
      this.listenersByTopic.set(topic, new Map());
    }
    const existingMap = this.listenersByTopic.get(topic)!;
    let subId = '';
    existingMap.forEach((existingHandler, key) => {
      if (existingHandler === handler) subId = key;
    });
    if (!subId) {
      subId = `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      existingMap.set(subId, handler);
    }

    if (tableConfig) this.tableConfigs.set(topic, tableConfig);

    if (this.checkConfigured() && tableConfig && !this.channels.hasChannel(topic)) {
      this.channels.ensureChannel(topic, tableConfig);
      this.recomputeConnectionState();
    }

    return () => {
      const topicMap = this.listenersByTopic.get(topic);
      if (topicMap) {
        topicMap.delete(subId);
        if (topicMap.size === 0) {
          this.listenersByTopic.delete(topic);
          this.tableConfigs.delete(topic);
          this.channels.removeChannelForTopic(topic);
        }
      }
    };
  }

  private handlePostgresChange(topic: string, payload: any) {
    const row = payload.new || payload.old || {};
    let canonicalEvent: CanonicalRealtimeEvent = 'ORDER_CREATED';

    if (payload.table === 'orders') {
      if (payload.eventType === 'INSERT') canonicalEvent = 'ORDER_CREATED';
      else if (payload.eventType === 'UPDATE') {
        const status = (row.status || '').toUpperCase();
        if (status === 'ACCEPTED') canonicalEvent = 'ORDER_ACCEPTED';
        else if (status === 'PREPARING') canonicalEvent = 'ORDER_PREPARING';
        else if (status === 'READY') canonicalEvent = 'ORDER_READY';
        else if (status === 'COMPLETED') canonicalEvent = 'ORDER_COMPLETED';
        else if (status === 'CANCELLED') canonicalEvent = 'ORDER_CANCELLED';
        else if (status === 'REJECTED') canonicalEvent = 'ORDER_REJECTED';
        else canonicalEvent = 'ORDER_ACCEPTED';
      }
    } else if (payload.table === 'payments') {
      canonicalEvent = (row.status || '').toUpperCase() === 'PAID' ? 'PAYMENT_CONFIRMED' : 'PAYMENT_FAILED';
    } else if (payload.table === 'menu_items' || payload.table === 'branch_menu_items') {
      canonicalEvent = 'MENU_ITEM_UPDATED';
    } else if (payload.table === 'reservations') {
      canonicalEvent = payload.eventType === 'INSERT' ? 'RESERVATION_CREATED' : 'RESERVATION_CONFIRMED';
    } else if (payload.table === 'custom_meal_requests' || payload.table === 'custom_meal_invitations') {
      canonicalEvent = 'CUSTOM_MEAL_CREATED';
    } else if (payload.table === 'restaurant_quotes') {
      canonicalEvent = 'CUSTOM_MEAL_QUOTE_CREATED';
    } else if (payload.table === 'notifications') {
      canonicalEvent = 'NOTIFICATION_CREATED';
    }

    this.dispatchToTopic(topic, {
      canonicalEvent,
      payload: row,
      source: 'SUPABASE_REALTIME',
      timestamp: new Date().toISOString(),
    });
  }

  public publishEvent<T = any>(
    topic: string,
    canonicalEvent: CanonicalRealtimeEvent,
    payload: T,
    source: 'SUPABASE_REALTIME' | 'OFFLINE_FALLBACK' | 'OPTIMISTIC_SYNC' = 'OFFLINE_FALLBACK'
  ) {
    this.dispatchToTopic(topic, {
      canonicalEvent,
      payload,
      source,
      timestamp: new Date().toISOString(),
    });
  }

  private dispatchToTopic(topic: string, eventData: any) {
    const exactListeners = this.listenersByTopic.get(topic);
    if (exactListeners) {
      exactListeners.forEach((handler) => {
        try {
          handler(eventData);
        } catch (err) {
          log.error(`[RealtimeService] Listener error on topic ${topic}:`, err);
        }
      });
    }

    this.listenersByTopic.forEach((listeners, key) => {
      if (key !== topic) {
        if (
          key === '*' ||
          (key.endsWith('*') && topic.startsWith(key.slice(0, -1))) ||
          (topic.startsWith('orders:') && key === 'orders:*')
        ) {
          listeners.forEach((handler) => {
            try {
              handler(eventData);
            } catch (err) {
              log.error(`[RealtimeService] Wildcard listener error on ${key}:`, err);
            }
          });
        }
      }
    });
  }

  public subscribeToOrder(orderId: string, handler: RealtimeEventHandler<OrderRealtimePayload>): () => void {
    return this.subscribe(`orders:${orderId}`, handler, { table: 'orders', filter: `id=eq.${orderId}` });
  }

  public subscribeToRestaurantOrders(
    restaurantId: string,
    handler: RealtimeEventHandler<OrderRealtimePayload>,
    branchId?: string
  ): () => void {
    const topic = branchId
      ? `orders:restaurant:${restaurantId}:branch:${branchId}`
      : `orders:restaurant:${restaurantId}`;
    const filter = branchId ? `branch_id=eq.${branchId}` : `restaurant_id=eq.${restaurantId}`;
    return this.subscribe(topic, handler, { table: 'orders', filter });
  }

  public subscribeToCustomerOrders(customerId: string, handler: RealtimeEventHandler<OrderRealtimePayload>): () => void {
    return this.subscribe(`orders:customer:${customerId}`, handler, {
      table: 'orders',
      filter: `user_id=eq.${customerId}`,
    });
  }

  public subscribeToMenu(restaurantId: string, handler: RealtimeEventHandler<MenuRealtimePayload>): () => void {
    return this.subscribe(`menu:${restaurantId}`, handler, {
      table: 'menu_items',
      filter: `restaurant_id=eq.${restaurantId}`,
    });
  }

  public subscribeToNotifications(userId: string, handler: RealtimeEventHandler<NotificationRealtimePayload>): () => void {
    return this.subscribe(`notifications:${userId}`, handler, {
      table: 'notifications',
      filter: `user_id=eq.${userId}`,
    });
  }

  public subscribeToReservations(restaurantId: string, handler: RealtimeEventHandler<ReservationRealtimePayload>): () => void {
    return this.subscribe(`reservations:restaurant:${restaurantId}`, handler, {
      table: 'reservations',
      filter: `restaurant_id=eq.${restaurantId}`,
    });
  }

  public subscribeToCustomMeals(restaurantId: string, handler: RealtimeEventHandler<CustomMealRealtimePayload>): () => void {
    return this.subscribe(`custom_meals:restaurant:${restaurantId}`, handler, {
      table: 'custom_meal_invitations',
      filter: `restaurant_id=eq.${restaurantId}`,
    });
  }

  public clearAll() {
    this.channels.removeAll();
    this.listenersByTopic.clear();
    this.tableConfigs.clear();
    this.resyncCallbacks.clear();
    this.statusListeners.clear();
    this.monitor.reset();
    this.connectionState = this.checkConfigured() ? 'CONNECTING' : 'LIVE';
  }
}

export const RealtimeService = new RealtimeServiceImpl();
