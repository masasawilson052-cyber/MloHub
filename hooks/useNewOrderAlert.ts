import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { Order } from '../types/domain';
import { filterBranchPaidPendingOrders } from '../services/orderAlertFilter';
import {
  playChime,
  speakNewOrderAmount,
  stopAlertSpeech,
  vibrateNewOrder,
} from '../services/orderAlertAudio';
import { translate } from '../i18n/translate';

export { filterBranchPaidPendingOrders } from '../services/orderAlertFilter';

const REPEAT_INTERVAL_MS = 10_000;
const MUTE_DURATION_MS = 2 * 60 * 1000; // 2 minutes max — never permanent

export interface NewOrderAlertState {
  unacknowledgedOrders: Order[];
  unacknowledgedCount: number;
  oldestOrder: Order | null;
  isMuted: boolean;
  muteRemainingSeconds: number;
  nowMs: number;
  acknowledgeOrder: (orderId: string) => void;
  acknowledgeAll: () => void;
  muteForTwoMinutes: () => void;
}

export function formatAlertDurationMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useNewOrderAlert(params: {
  orders: Order[];
  selectedBranchId?: string;
  isShiftActive: boolean;
  language: 'en' | 'sw';
}): NewOrderAlertState {
  const { orders, selectedBranchId, isShiftActive, language } = params;

  const [acknowledgedIds, setAcknowledgedIds] = useState<string[]>([]);
  const [mutedUntilMs, setMutedUntilMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const originalTitleRef = useRef<string | null>(null);
  const lastAlertedOrderIdsRef = useRef<string>('');

  const paidPendingOrders = useMemo(
    () => filterBranchPaidPendingOrders(orders, selectedBranchId),
    [orders, selectedBranchId]
  );

  // Drop acknowledged IDs for orders that are no longer PENDING
  useEffect(() => {
    const activeIds = new Set(paidPendingOrders.map((o) => o.id));
    setAcknowledgedIds((prev) => {
      const next = prev.filter((id) => activeIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [paidPendingOrders]);

  const acknowledgedSet = useMemo(() => new Set(acknowledgedIds), [acknowledgedIds]);

  const unacknowledgedOrders = useMemo(() => {
    return paidPendingOrders
      .filter((o) => !acknowledgedSet.has(o.id))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [paidPendingOrders, acknowledgedSet]);

  const unacknowledgedCount = unacknowledgedOrders.length;
  const oldestOrder = unacknowledgedOrders[0] ?? null;
  const newestOrder = unacknowledgedOrders[unacknowledgedOrders.length - 1] ?? null;

  const isMuted = mutedUntilMs > nowMs;
  const muteRemainingSeconds = isMuted ? Math.ceil((mutedUntilMs - nowMs) / 1000) : 0;

  // 1-second clock tick whenever alerts are visible or mute countdown is active
  useEffect(() => {
    if (unacknowledgedCount === 0 && !isMuted) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [unacknowledgedCount, isMuted]);

  // Ongoing background heartbeat notification on Android while orders are waiting
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const HEARTBEAT_ID = 'mlohub-partner-heartbeat';
    const syncHeartbeat = (appState: string) => {
      try {
        const Notifications = require('expo-notifications');
        if (appState !== 'active' && isShiftActive && paidPendingOrders.length > 0) {
          const count = paidPendingOrders.length;
          const body = translate('portal.alerts.heartbeatWaiting', language, { count });
          void Notifications.scheduleNotificationAsync({
            identifier: HEARTBEAT_ID,
            content: {
              title: 'MloHub Partner',
              body,
              sticky: true,
              autoDismiss: false,
            },
            trigger: null,
          }).catch(() => {});
        } else {
          void Notifications.dismissNotificationAsync?.(HEARTBEAT_ID).catch(() => {});
        }
      } catch {
        // ignore in environments without expo-notifications
      }
    };
    syncHeartbeat(AppState.currentState);
    const sub = AppState.addEventListener('change', syncHeartbeat);
    return () => {
      sub.remove();
      syncHeartbeat('active');
    };
  }, [isShiftActive, paidPendingOrders.length, language]);

  const triggerSinglePulse = useCallback(async () => {
    if (!newestOrder) return;
    await playChime('new-order');
    void vibrateNewOrder();
    // Slight delay so the chime rings clearly before the spoken amount
    setTimeout(() => {
      void speakNewOrderAmount(
        newestOrder.totalTzs,
        language,
        unacknowledgedCount,
        newestOrder.fulfillmentType
      );
    }, 550);
  }, [newestOrder, language, unacknowledgedCount]);

  // Repeating 10-second chime + voice loop while unacknowledged paid orders exist
  useEffect(() => {
    if (!isShiftActive || unacknowledgedCount === 0 || isMuted) {
      if (unacknowledgedCount === 0 || !isShiftActive) {
        stopAlertSpeech();
      }
      return;
    }

    const signature = unacknowledgedOrders.map((o) => o.id).join(',');
    const isFreshArrival = signature !== lastAlertedOrderIdsRef.current;
    lastAlertedOrderIdsRef.current = signature;

    if (isFreshArrival) {
      void triggerSinglePulse();
    }

    const intervalId = setInterval(() => {
      void triggerSinglePulse();
    }, REPEAT_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [isShiftActive, unacknowledgedCount, isMuted, unacknowledgedOrders, triggerSinglePulse]);

  // Reset signature when queue clears so the next order fires immediately
  useEffect(() => {
    if (unacknowledgedCount === 0) {
      lastAlertedOrderIdsRef.current = '';
      setMutedUntilMs(0);
    }
  }, [unacknowledgedCount]);

  // Prompt P3-2: Distinct short chime once for newly arrived auto-accepted orders
  const seenAutoAcceptedRef = useRef<Set<string>>(new Set());
  const autoHydratedRef = useRef(false);
  useEffect(() => {
    const autoList = orders.filter((o) => o.autoAccepted && o.status === 'PREPARING');
    if (!autoHydratedRef.current) {
      autoList.forEach((o) => seenAutoAcceptedRef.current.add(o.id));
      autoHydratedRef.current = true;
      return;
    }
    if (!isShiftActive || isMuted) return;
    let hasFresh = false;
    for (const o of autoList) {
      if (!seenAutoAcceptedRef.current.has(o.id)) {
        seenAutoAcceptedRef.current.add(o.id);
        hasFresh = true;
      }
    }
    if (hasFresh) {
      void playChime('auto-accept');
    }
  }, [orders, isShiftActive, isMuted]);

  // Flash browser tab title on web while unacknowledged orders > 0
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    if (unacknowledgedCount === 0) {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
      return;
    }

    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title || 'MloHub Restaurant Portal';
    }

    const flashTitle =
      translate("customer.useNewOrderAlert.newOrder", language, { v0: unacknowledgedCount });
    let showFlash = true;
    document.title = flashTitle;

    const flashInterval = setInterval(() => {
      showFlash = !showFlash;
      document.title = showFlash ? flashTitle : originalTitleRef.current || 'MloHub';
    }, 1000);

    return () => {
      clearInterval(flashInterval);
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
      }
    };
  }, [unacknowledgedCount, language]);

  const acknowledgeOrder = useCallback((orderId: string) => {
    setAcknowledgedIds((prev) => (prev.includes(orderId) ? prev : [...prev, orderId]));
    stopAlertSpeech();
  }, []);

  const acknowledgeAll = useCallback(() => {
    setAcknowledgedIds(paidPendingOrders.map((o) => o.id));
    stopAlertSpeech();
  }, [paidPendingOrders]);

  const muteForTwoMinutes = useCallback(() => {
    const until = Date.now() + MUTE_DURATION_MS;
    setMutedUntilMs(until);
    setNowMs(Date.now());
    stopAlertSpeech();
  }, []);

  return {
    unacknowledgedOrders,
    unacknowledgedCount,
    oldestOrder,
    isMuted,
    muteRemainingSeconds,
    nowMs,
    acknowledgeOrder,
    acknowledgeAll,
    muteForTwoMinutes,
  };
}
