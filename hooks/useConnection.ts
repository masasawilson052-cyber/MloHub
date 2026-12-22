import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  ConnectionStatus,
  classifyConnection,
  getRecentApiLatencies,
} from './connectionLogic';

type ReconnectListener = () => void;
const reconnectListeners = new Set<ReconnectListener>();
let lastGlobalStatus: ConnectionStatus = 'online';

export function subscribeOnReconnect(listener: ReconnectListener): () => void {
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
}

function notifyReconnectOnce(): void {
  reconnectListeners.forEach((fn) => {
    const jitterMs = Math.floor(Math.random() * 1500);
    setTimeout(() => {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    }, jitterMs);
  });
}

export function useConnection(): {
  status: ConnectionStatus;
  since: Date;
  isOnline: boolean;
  isSlow: boolean;
} {
  const [status, setStatus] = useState<ConnectionStatus>(() => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      const conn = (navigator as any).connection;
      return classifyConnection({
        isConnected: navigator.onLine !== false,
        webEffectiveType: conn?.effectiveType ?? null,
        recentLatenciesMs: getRecentApiLatencies(),
      });
    }
    return 'online';
  });
  const [since, setSince] = useState<Date>(() => new Date());
  const prevStatusRef = useRef<ConnectionStatus>(status);

  useEffect(() => {
    const updateStatus = (next: ConnectionStatus) => {
      if (prevStatusRef.current === 'offline' && next !== 'offline') {
        if (lastGlobalStatus === 'offline') {
          lastGlobalStatus = next;
          notifyReconnectOnce();
        }
      }
      lastGlobalStatus = next;
      if (prevStatusRef.current !== next) {
        prevStatusRef.current = next;
        setStatus(next);
        setSince(new Date());
      }
    };

    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      const evaluateWeb = () => {
        const conn = (navigator as any).connection;
        updateStatus(
          classifyConnection({
            isConnected: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
            webEffectiveType: conn?.effectiveType ?? null,
            recentLatenciesMs: getRecentApiLatencies(),
          })
        );
      };
      window.addEventListener('online', evaluateWeb);
      window.addEventListener('offline', evaluateWeb);
      evaluateWeb();
      return () => {
        window.removeEventListener('online', evaluateWeb);
        window.removeEventListener('offline', evaluateWeb);
      };
    }

    let unsubscribe: (() => void) | undefined;
    try {
      const NetInfo = require('@react-native-community/netinfo').default;
      unsubscribe = NetInfo.addEventListener((state: any) => {
        updateStatus(
          classifyConnection({
            isConnected: state.isConnected,
            isInternetReachable: state.isInternetReachable,
            cellularGeneration: state.details?.cellularGeneration ?? null,
            recentLatenciesMs: getRecentApiLatencies(),
          })
        );
      });
    } catch {
      // ignore in test env
    }
    return () => {
      unsubscribe?.();
    };
  }, []);

  return {
    status,
    since,
    isOnline: status !== 'offline',
    isSlow: status === 'slow',
  };
}
