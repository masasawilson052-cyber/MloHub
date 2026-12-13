import { useState, useEffect, useRef, useCallback } from 'react';
import { Platform } from 'react-native';
import { RealtimeStatus } from '../components/restaurant/RestaurantPortalHeader';

const SHIFT_POLL_INTERVAL_MS = 30_000;

export interface PortalConnectionSafetyState {
  isOffline: boolean;
  isBrowserOffline: boolean;
  lastSyncedAtMs: number | null;
  triggerManualReconnect: () => Promise<void>;
}

export function usePortalConnectionSafety(params: {
  realtimeStatus: RealtimeStatus;
  isShiftActive: boolean;
  onSyncOrders: () => Promise<void>;
  onReconnectRealtime?: () => void;
}): PortalConnectionSafetyState {
  const { realtimeStatus, isShiftActive, onSyncOrders, onReconnectRealtime } = params;

  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(() => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return !navigator.onLine;
    }
    return false;
  });
  const [pollFailed, setPollFailed] = useState(false);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);

  const wasOfflineRef = useRef<boolean>(false);
  const syncRef = useRef(onSyncOrders);
  syncRef.current = onSyncOrders;

  const isOffline = isBrowserOffline || realtimeStatus === 'OFFLINE' || pollFailed;

  const runSync = useCallback(async () => {
    try {
      await syncRef.current();
      setPollFailed(false);
      setLastSyncedAtMs(Date.now());
    } catch {
      setPollFailed(true);
    }
  }, []);

  // Browser online/offline listeners (Web)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handleOffline = () => {
      setIsBrowserOffline(true);
    };
    const handleOnline = () => {
      setIsBrowserOffline(false);
      // RealtimeService's connection monitor handles socket reconnection & single resync;
      // avoid calling onReconnectRealtime() here so channels are not torn down unnecessarily.
      void runSync();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [runSync]);

  // Resync immediately whenever connection transitions from offline -> online
  useEffect(() => {
    if (wasOfflineRef.current && !isOffline) {
      void runSync();
    }
    wasOfflineRef.current = isOffline;
  }, [isOffline, runSync]);

  // 20-second fallback poll ONLY when not LIVE while a shift is active so silent disconnects never hide orders
  useEffect(() => {
    if (!isShiftActive || realtimeStatus === 'LIVE') return;

    const pollId = setInterval(() => {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsBrowserOffline(true);
        return;
      }
      void runSync();
    }, 20_000);

    return () => {
      clearInterval(pollId);
    };
  }, [isShiftActive, realtimeStatus, runSync]);

  const triggerManualReconnect = useCallback(async () => {
    onReconnectRealtime?.();
    await runSync();
  }, [onReconnectRealtime, runSync]);

  return {
    isOffline,
    isBrowserOffline,
    lastSyncedAtMs,
    triggerManualReconnect,
  };
}
