import { useCallback, useEffect, useRef, useState } from 'react';
import { OfflineCacheService } from '../services/offlineCache.service';
import { CACHE_TTL_MS } from '../services/offlineCacheLogic';
import { subscribeOnReconnect, useConnection } from './useConnection';

export const SKELETON_DELAY_MS = 150;
export const SKELETON_MIN_SHOW_MS = 300;
export const STALE_TIMES_MS = 10 * 60 * 1000;

export interface UseSavedFirstOptions {
  ttlMs?: number;
  userScoped?: boolean;
  enabled?: boolean;
}

export function isSavedTimesStale(savedAt: number | null, isOnline: boolean, nowMs: number = Date.now()): boolean {
  if (isOnline || !savedAt) return false;
  return nowMs - savedAt > STALE_TIMES_MS;
}

export function useSavedFirst<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: UseSavedFirstOptions = {}
) {
  const { ttlMs = CACHE_TTL_MS.DEFAULT, userScoped = false, enabled = true } = options;
  const { isOnline } = useConnection();

  const initialMem = OfflineCacheService.getMemory<T>(key);
  const [data, setData] = useState<T | null>(initialMem?.data ?? null);
  const [savedAt, setSavedAt] = useState<number | null>(initialMem?.updatedAt ?? null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const skeletonShownAtRef = useRef<number | null>(null);
  const hasDataRef = useRef<boolean>(initialMem?.data != null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setIsRefreshing(true);
    setError(null);

    if (!hasDataRef.current) {
      const cached = await OfflineCacheService.getSavedFirst<T>(key);
      if (cached) {
        hasDataRef.current = true;
        setData(cached.data);
        setSavedAt(cached.updatedAt);
      }
    }

    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    if (!hasDataRef.current) {
      delayTimer = setTimeout(() => {
        if (!hasDataRef.current) {
          skeletonShownAtRef.current = Date.now();
          setShowSkeleton(true);
        }
      }, SKELETON_DELAY_MS);
    }

    try {
      const fresh = await fetcherRef.current();
      hasDataRef.current = true;
      setData(fresh);
      const now = Date.now();
      setSavedAt(now);
      await OfflineCacheService.setSavedFirst(key, fresh, ttlMs, userScoped);
    } catch (err: any) {
      setError(err instanceof Error ? err : new Error(String(err || 'Load failed')));
    } finally {
      if (delayTimer) clearTimeout(delayTimer);
      setIsRefreshing(false);
      if (skeletonShownAtRef.current != null) {
        const elapsed = Date.now() - skeletonShownAtRef.current;
        const remaining = Math.max(0, SKELETON_MIN_SHOW_MS - elapsed);
        setTimeout(() => {
          skeletonShownAtRef.current = null;
          setShowSkeleton(false);
        }, remaining);
      } else {
        setShowSkeleton(false);
      }
    }
  }, [key, ttlMs, userScoped, enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    return subscribeOnReconnect(() => {
      void refresh();
    });
  }, [enabled, refresh]);

  return {
    data,
    savedAt,
    isRefreshing,
    showSkeleton,
    isStaleTimes: isSavedTimesStale(savedAt, isOnline),
    error,
    reload: refresh,
  };
}
