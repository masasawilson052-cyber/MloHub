import { useState, useEffect, useCallback, useRef } from 'react';
import { DiscoveryFeedRepository } from '../repositories/discoveryFeed.repository';
import { OfflineCacheService } from '../services/offlineCache.service';
import {
  DiscoveryFeedFilters,
  DiscoveryFeedItem,
  DiscoveryFeedPage,
  DiscoveryFeedSort,
  DiscoveryServiceMode,
} from '../types/discoveryFeed';

const memoryDiscoveryCache = new Map<string, { data: DiscoveryFeedPage; updatedAt: number }>();

function makeKey(
  service: DiscoveryServiceMode,
  sort: DiscoveryFeedSort,
  filters: DiscoveryFeedFilters,
  lat?: number,
  lng?: number
): string {
  const latKey = lat != null ? lat.toFixed(2) : 'any';
  const lngKey = lng != null ? lng.toFixed(2) : 'any';
  return `${service}_${sort}_${latKey}_${lngKey}_${JSON.stringify(filters)}`;
}

export function useDiscoveryFeed(params: {
  latitude?: number;
  longitude?: number;
  service: DiscoveryServiceMode;
  sort: DiscoveryFeedSort;
  filters: DiscoveryFeedFilters;
  limit?: number;
  enabled?: boolean;
}) {
  const { latitude, longitude, service, sort, filters, limit = 20, enabled = true } = params;
  const cacheKey = makeKey(service, sort, filters, latitude, longitude);

  const initialMem = enabled ? memoryDiscoveryCache.get(cacheKey) : undefined;
  const [page, setPage] = useState<DiscoveryFeedPage | null>(initialMem?.data ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(enabled && !initialMem);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(initialMem?.updatedAt ?? null);
  const [isShowingCached, setIsShowingCached] = useState<boolean>(false);

  const reqSeqRef = useRef(0);

  const fetchFirstPage = useCallback(
    async (hasStale: boolean) => {
      const seq = ++reqSeqRef.current;
      if (!hasStale) setIsLoading(true);
      setError(null);

      try {
        const fresh = await DiscoveryFeedRepository.getDiscoveryFeed({
          latitude: latitude ?? null,
          longitude: longitude ?? null,
          service,
          sort,
          filters,
          cursor: null,
          limit,
        });
        if (seq !== reqSeqRef.current) return;

        const now = Date.now();
        memoryDiscoveryCache.set(cacheKey, { data: fresh, updatedAt: now });
        setPage(fresh);
        setCachedAt(now);
        setIsShowingCached(false);
        setIsLoading(false);
        void OfflineCacheService.saveDiscoveryFeed(cacheKey, fresh);
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        setIsLoading(false);
        if (hasStale) {
          setIsShowingCached(true);
        } else {
          setError(err?.message || 'Could not load nearby restaurants.');
        }
      }
    },
    [cacheKey, filters, latitude, limit, longitude, service, sort]
  );

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    let active = true;
    const mem = memoryDiscoveryCache.get(cacheKey);
    if (mem) {
      setPage(mem.data);
      setCachedAt(mem.updatedAt);
      setIsLoading(false);
      void fetchFirstPage(true);
      return () => {
        active = false;
      };
    }

    setIsLoading(true);
    setError(null);

    OfflineCacheService.getDiscoveryFeed<DiscoveryFeedPage>(cacheKey).then((disk) => {
      if (!active) return;
      if (disk?.data) {
        memoryDiscoveryCache.set(cacheKey, { data: disk.data, updatedAt: disk.updatedAt });
        setPage(disk.data);
        setCachedAt(disk.updatedAt);
        setIsShowingCached(true);
        setIsLoading(false);
        void fetchFirstPage(true);
      } else {
        void fetchFirstPage(false);
      }
    });

    return () => {
      active = false;
    };
  }, [cacheKey, enabled, fetchFirstPage]);

  const loadMore = useCallback(async () => {
    if (!page?.nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await DiscoveryFeedRepository.getDiscoveryFeed({
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        service,
        sort,
        filters,
        cursor: page.nextCursor,
        limit,
      });

      const seenBranches = new Set(page.all.map((r) => r.branchId));
      const newRows: DiscoveryFeedItem[] = next.all.filter((r) => !seenBranches.has(r.branchId));
      const mergedAll = [...page.all, ...newRows];
      const merged: DiscoveryFeedPage = {
        primary: mergedAll.filter((r) => r.resultGroup === 'PRIMARY'),
        fartherAway: mergedAll.filter((r) => r.resultGroup === 'FARTHER_AWAY'),
        all: mergedAll,
        nextCursor: next.nextCursor,
      };
      setPage(merged);
    } catch {
      // Keep existing page intact on pagination error
    } finally {
      setIsLoadingMore(false);
    }
  }, [filters, isLoadingMore, latitude, limit, longitude, page, service, sort]);

  const reload = useCallback(() => {
    void fetchFirstPage(Boolean(page));
  }, [fetchFirstPage, page]);

  return {
    primary: page?.primary ?? [],
    fartherAway: page?.fartherAway ?? [],
    all: page?.all ?? [],
    nextCursor: page?.nextCursor ?? null,
    isLoading,
    isLoadingMore,
    error,
    cachedAt,
    isShowingCached,
    loadMore,
    reload,
  };
}
