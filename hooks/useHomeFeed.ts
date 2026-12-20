import { useState, useEffect, useCallback, useRef } from 'react';
import { DiscoveryFeedRepository } from '../repositories/discoveryFeed.repository';
import { OfflineCacheService } from '../services/offlineCache.service';
import { DiscoveryServiceMode, HomeFeedData } from '../types/discoveryFeed';
import { getStaticHomeShellSeed } from '../config/staticHomeShell';

const memoryHomeCache = new Map<string, { data: HomeFeedData; updatedAt: number }>();

function makeCacheKey(service: DiscoveryServiceMode, lat?: number, lng?: number): string {
  const latKey = lat != null ? lat.toFixed(2) : 'any';
  const lngKey = lng != null ? lng.toFixed(2) : 'any';
  return `${service}_${latKey}_${lngKey}`;
}

export function useHomeFeed(params: {
  latitude?: number;
  longitude?: number;
  service: DiscoveryServiceMode;
}) {
  const { latitude, longitude, service } = params;
  const cacheKey = makeCacheKey(service, latitude, longitude);

  const initialMem = memoryHomeCache.get(cacheKey);
  const [data, setData] = useState<HomeFeedData | null>(
    initialMem?.data ?? getStaticHomeShellSeed(service)
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(initialMem?.updatedAt ?? null);
  const [isShowingCached, setIsShowingCached] = useState<boolean>(false);

  const reqSeqRef = useRef(0);

  const fetchFresh = useCallback(
    async (hasStaleData: boolean) => {
      const seq = ++reqSeqRef.current;
      if (hasStaleData) {
        setIsRevalidating(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const fresh = await DiscoveryFeedRepository.getHomeFeed({
          latitude: latitude ?? null,
          longitude: longitude ?? null,
          service,
        });
        if (seq !== reqSeqRef.current) return;

        const now = Date.now();
        memoryHomeCache.set(cacheKey, { data: fresh, updatedAt: now });
        setData(fresh);
        setCachedAt(now);
        setIsShowingCached(false);
        setIsLoading(false);
        setIsRevalidating(false);
        void OfflineCacheService.saveHomeFeed(cacheKey, fresh);
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        setIsLoading(false);
        setIsRevalidating(false);
        if (hasStaleData) {
          setIsShowingCached(true);
        } else {
          setError(err?.message || 'Could not load feed.');
        }
      }
    },
    [cacheKey, latitude, longitude, service]
  );

  useEffect(() => {
    let active = true;
    const mem = memoryHomeCache.get(cacheKey);
    if (mem) {
      setData(mem.data);
      setCachedAt(mem.updatedAt);
      setIsLoading(false);
      void fetchFresh(true);
      return () => {
        active = false;
      };
    }

    setIsLoading(true);
    setError(null);

    OfflineCacheService.getHomeFeed<HomeFeedData>(cacheKey).then((disk) => {
      if (!active) return;
      if (disk?.data) {
        memoryHomeCache.set(cacheKey, { data: disk.data, updatedAt: disk.updatedAt });
        setData(disk.data);
        setCachedAt(disk.updatedAt);
        setIsShowingCached(true);
        setIsLoading(false);
        void fetchFresh(true);
      } else {
        void fetchFresh(false);
      }
    });

    return () => {
      active = false;
    };
  }, [cacheKey, fetchFresh]);

  const loadMore = useCallback(async () => {
    if (!data?.nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await DiscoveryFeedRepository.getDiscoveryFeed({
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        service,
        sort: 'RECOMMENDED',
        filters: {},
        cursor: data.nextCursor,
        limit: 20,
      });

      const seenBranches = new Set([
        ...data.restaurants.map((r) => r.branchId),
        ...data.fartherAway.map((r) => r.branchId),
      ]);
      const nextPrimary = next.primary.filter((r) => !seenBranches.has(r.branchId));
      const nextFarther = next.fartherAway.filter((r) => !seenBranches.has(r.branchId));

      const merged: HomeFeedData = {
        ...data,
        restaurants: [...data.restaurants, ...nextPrimary],
        fartherAway: [...data.fartherAway, ...nextFarther],
        nextCursor: next.nextCursor,
      };
      setData(merged);
    } catch {
      // Keep current home feed intact on pagination error
    } finally {
      setIsLoadingMore(false);
    }
  }, [data, isLoadingMore, latitude, longitude, service]);

  const reload = useCallback(() => {
    void fetchFresh(Boolean(data));
  }, [data, fetchFresh]);

  return {
    data,
    isLoading,
    isRevalidating,
    isLoadingMore,
    error,
    cachedAt,
    isShowingCached,
    loadMore,
    reload,
  };
}
