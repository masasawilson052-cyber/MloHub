import { useState, useEffect, useCallback, useRef } from 'react';
import { RestaurantPageRepository } from '../repositories/restaurantPage.repository';
import { OfflineCacheService } from '../services/offlineCache.service';
import { DiscoveryServiceMode } from '../types/discoveryFeed';
import { RestaurantPageData } from '../types/restaurantPage';

const memoryPageCache = new Map<string, { data: RestaurantPageData; updatedAt: number }>();

function makeKey(
  restaurantId: string,
  service: DiscoveryServiceMode,
  lat?: number,
  lng?: number,
  branchId?: string
): string {
  const latKey = lat != null ? lat.toFixed(2) : 'any';
  const lngKey = lng != null ? lng.toFixed(2) : 'any';
  return `page_${restaurantId}_${service}_${latKey}_${lngKey}_${branchId || 'auto'}`;
}

export function useRestaurantPage(params: {
  restaurantId?: string;
  latitude?: number;
  longitude?: number;
  service?: DiscoveryServiceMode;
  branchId?: string;
}) {
  const { restaurantId, latitude, longitude, service = 'DELIVERY', branchId } = params;
  const cacheKey = restaurantId ? makeKey(restaurantId, service, latitude, longitude, branchId) : '';

  const initialMem = cacheKey ? memoryPageCache.get(cacheKey) : undefined;
  const [data, setData] = useState<RestaurantPageData | null>(initialMem?.data ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(restaurantId) && !initialMem);
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(initialMem?.updatedAt ?? null);
  const [isShowingCached, setIsShowingCached] = useState<boolean>(false);

  const reqSeqRef = useRef(0);

  const fetchFresh = useCallback(
    async (hasStale: boolean) => {
      if (!restaurantId) return;
      const seq = ++reqSeqRef.current;
      if (hasStale) setIsRevalidating(true);
      else setIsLoading(true);
      setError(null);

      try {
        const fresh = await RestaurantPageRepository.getRestaurantPage({
          restaurantId,
          latitude: latitude ?? null,
          longitude: longitude ?? null,
          service,
          branchId: branchId ?? null,
        });
        if (seq !== reqSeqRef.current) return;

        const now = Date.now();
        if (fresh.status === 'OK') {
          memoryPageCache.set(cacheKey, { data: fresh, updatedAt: now });
          void OfflineCacheService.saveMenu(cacheKey, fresh);
        }
        setData(fresh);
        setCachedAt(now);
        setIsShowingCached(false);
        setIsLoading(false);
        setIsRevalidating(false);
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        setIsLoading(false);
        setIsRevalidating(false);
        if (hasStale) {
          setIsShowingCached(true);
        } else {
          setError(err?.message || 'Could not load restaurant page.');
        }
      }
    },
    [branchId, cacheKey, latitude, longitude, restaurantId, service]
  );

  useEffect(() => {
    if (!restaurantId) {
      setIsLoading(false);
      return;
    }

    let active = true;
    const mem = memoryPageCache.get(cacheKey);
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

    OfflineCacheService.getMenu<RestaurantPageData>(cacheKey).then((disk) => {
      if (!active) return;
      if (disk?.data && disk.data.status === 'OK') {
        memoryPageCache.set(cacheKey, { data: disk.data, updatedAt: disk.updatedAt });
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
  }, [cacheKey, fetchFresh, restaurantId]);

  const reload = useCallback(() => {
    void fetchFresh(Boolean(data));
  }, [data, fetchFresh]);

  return {
    data,
    isLoading,
    isRevalidating,
    error,
    cachedAt,
    isShowingCached,
    reload,
  };
}
