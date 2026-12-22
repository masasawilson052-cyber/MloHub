import { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Order } from '../../types/domain';
import { useAuth } from '../../context/AuthContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { OrderRepository } from '../../repositories/orders.repository';
import {
  CustomerDeliveryInfo,
  DeliveryRepository,
} from '../../repositories/delivery.repository';
import { CustomerOrderRefundTimeline } from '../../types/moneyControl';
import {
  setActiveOrderNumber,
  subscribeActiveOrderRefresh,
} from '../../utils/activeOrderScreen';

export interface UseOrderTrackingResult {
  order: Order | null;
  deliveryInfo: CustomerDeliveryInfo | null;
  refundTimeline: CustomerOrderRefundTimeline | null;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastUpdated: Date;
  nowMs: number;
  refresh: () => Promise<void>;
}

export function useOrderTracking(orderNumber: string): UseOrderTrackingResult {
  const { user, isAuthenticated } = useAuth();
  const { allOrders, isLoading: activeLoading, lastUpdated, refreshOrders } = useActiveOrders();

  const [directOrder, setDirectOrder] = useState<Order | null>(null);
  const [directLoading, setDirectLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deliveryInfo, setDeliveryInfo] = useState<CustomerDeliveryInfo | null>(null);
  const [refundTimeline, setRefundTimeline] = useState<CustomerOrderRefundTimeline | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const arrivedHapticPlayedRef = useRef(false);

  const matchedOrder =
    allOrders.find((o) => o.orderNumber === orderNumber || o.id === orderNumber) || directOrder;

  const fetchDirect = useCallback(async () => {
    if (!orderNumber || !isAuthenticated) {
      setDirectLoading(false);
      return;
    }
    try {
      const found = await OrderRepository.getOrderByNumber(orderNumber);
      if (found) setDirectOrder(found);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load order');
    } finally {
      setDirectLoading(false);
    }
  }, [orderNumber, isAuthenticated]);

  useEffect(() => {
    void fetchDirect();
  }, [fetchDirect]);

  const loadAuxData = useCallback(async (target: Order | null) => {
    if (!target) return;
    const isDeliveryCheck =
      target.status === 'OUT_FOR_DELIVERY' ||
      (target.status === 'READY' && target.fulfillmentType !== 'Delivery');
    if (isDeliveryCheck) {
      try {
        const info = await DeliveryRepository.getCustomerDeliveryInfo(target.id);
        setDeliveryInfo(info);
        if (info?.deliveryArrivedAt && !arrivedHapticPlayedRef.current) {
          arrivedHapticPlayedRef.current = true;
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } catch {
        // best-effort
      }
    }
    if (target.status === 'CANCELLED' || target.status === 'REJECTED') {
      try {
        const rf = await OrderRepository.getOrderRefundStatus(target.id);
        setRefundTimeline((rf ?? null) as CustomerOrderRefundTimeline | null);
      } catch {
        // best-effort
      }
    }
  }, []);

  useEffect(() => {
    void loadAuxData(matchedOrder ?? null);
  }, [matchedOrder?.id, matchedOrder?.status, matchedOrder?.updatedAt, loadAuxData]);

  useEffect(() => {
    if (!matchedOrder?.orderNumber) return;
    setActiveOrderNumber(matchedOrder.orderNumber);
    return () => setActiveOrderNumber(null);
  }, [matchedOrder?.orderNumber]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([refreshOrders(), fetchDirect()]);
      if (matchedOrder) {
        await loadAuxData(matchedOrder);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [refreshOrders, fetchDirect, matchedOrder, loadAuxData]);

  useEffect(() => {
    return subscribeActiveOrderRefresh(() => {
      void refresh();
    });
  }, [refresh]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const isLoading = !matchedOrder && (activeLoading || directLoading) && Boolean(user);

  return {
    order: matchedOrder ?? null,
    deliveryInfo,
    refundTimeline,
    isLoading,
    isRefreshing,
    error,
    lastUpdated,
    nowMs,
    refresh,
  };
}
