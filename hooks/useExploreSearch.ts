import { useState, useEffect, useCallback, useRef } from 'react';
import { DiscoveryRepository } from '../repositories/discovery.repository';
import { SupplyGapService } from '../services/SupplyGapService';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
} from '../services/recentSearches.service';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../types/discoveryFeed';
import { ExploreSort } from '../types/discovery';
import { ExploreDishItem, PopularSearchTerm } from '../types/exploreSearch';

const EXPLORE_SESSION_ID = `explore_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export function useExploreSearch(params: {
  query: string;
  latitude?: number;
  longitude?: number;
  ward?: string;
  service: DiscoveryServiceMode;
  sort: ExploreSort;
  maxPriceTzs?: number;
  maxDistanceKm?: number;
  openNow?: boolean;
  verifiedKitchen?: boolean;
  cuisineTypes?: string[];
  categoryKeywords?: string[];
}) {
  const {
    query,
    latitude,
    longitude,
    ward,
    service,
    sort,
    maxPriceTzs,
    maxDistanceKm,
    openNow,
    verifiedKitchen,
    cuisineTypes,
    categoryKeywords,
  } = params;

  const [dishes, setDishes] = useState<ExploreDishItem[]>([]);
  const [restaurants, setRestaurants] = useState<DiscoveryFeedItem[]>([]);
  const [closeMatches, setCloseMatches] = useState<ExploreDishItem[]>([]);
  const [matchedTerm, setMatchedTerm] = useState<string | null>(null);
  const [matchedVia, setMatchedVia] = useState<'EXACT' | 'SYNONYM' | 'FUZZY' | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [popularTerms, setPopularTerms] = useState<PopularSearchTerm[]>([]);

  const seqRef = useRef(0);
  const lastRecordedKeyRef = useRef('');

  useEffect(() => {
    void getRecentSearches().then(setRecentSearches);
  }, []);

  useEffect(() => {
    let active = true;
    void DiscoveryRepository.getPopularSearchTerms(latitude ?? null, longitude ?? null, 8).then((terms) => {
      if (active) setPopularTerms(terms);
    });
    return () => {
      active = false;
    };
  }, [latitude, longitude]);

  const cuisineKey = JSON.stringify(cuisineTypes || []);
  const keywordsKey = JSON.stringify(categoryKeywords || []);

  const executeSearch = useCallback(async () => {
    const seq = ++seqRef.current;
    setIsLoading(true);
    setError(null);
    const trimmed = query.trim();

    try {
      const res = await DiscoveryRepository.searchExplore({
        query: trimmed || undefined,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        ward: ward || null,
        service,
        sort,
        maxPriceTzs,
        maxDistanceKm,
        openNow,
        verifiedKitchen,
        cuisineTypes,
        categoryKeywords,
        limit: 40,
      });

      if (seq !== seqRef.current) return;

      setDishes(res.dishes);
      setRestaurants(res.restaurants);
      setMatchedTerm(res.matchedTerm);
      setMatchedVia(res.matchedVia);

      const totalFound = res.dishes.length + res.restaurants.length;

      if (trimmed) {
        void addRecentSearch(trimmed).then((updated) => {
          if (seq === seqRef.current) setRecentSearches(updated);
        });

        const recordKey = `${trimmed.toLowerCase()}::${service}::${totalFound}`;
        if (lastRecordedKeyRef.current !== recordKey) {
          lastRecordedKeyRef.current = recordKey;
          try {
            const evt = SupplyGapService.recordSearch({
              query: trimmed,
              sessionId: EXPLORE_SESSION_ID,
              rawLatitude: latitude ?? null,
              rawLongitude: longitude ?? null,
              cuisineCategory: cuisineTypes?.[0],
              resultsCount: totalFound,
            });
            void SupplyGapService.persistSearchEvent(evt).catch(() => {});
          } catch {}
        }
      }

      if (trimmed && totalFound === 0) {
        try {
          const fallback = await DiscoveryRepository.searchExplore({
            query: undefined,
            latitude: latitude ?? null,
            longitude: longitude ?? null,
            ward: ward || null,
            service,
            sort: 'RECOMMENDED',
            limit: 6,
          });
          if (seq === seqRef.current) {
            setCloseMatches(fallback.dishes.slice(0, 6));
          }
        } catch {
          if (seq === seqRef.current) setCloseMatches([]);
        }
      } else {
        setCloseMatches([]);
      }
    } catch (err: any) {
      if (seq !== seqRef.current) return;
      setError(err?.message || 'Could not load search results.');
    } finally {
      if (seq === seqRef.current) setIsLoading(false);
    }
  }, [
    query,
    latitude,
    longitude,
    ward,
    service,
    sort,
    maxPriceTzs,
    maxDistanceKm,
    openNow,
    verifiedKitchen,
    cuisineKey,
    keywordsKey,
  ]);

  useEffect(() => {
    void executeSearch();
  }, [executeSearch]);

  const handleClearRecent = useCallback(async () => {
    await clearRecentSearches();
    setRecentSearches([]);
  }, []);

  const handleRemoveRecent = useCallback(async (term: string) => {
    const next = await removeRecentSearch(term);
    setRecentSearches(next);
  }, []);

  const primaryDishes = dishes.filter((d) => d.resultGroup === 'PRIMARY');
  const fartherDishes = dishes.filter((d) => d.resultGroup === 'FARTHER_AWAY');
  const primaryRestaurants = restaurants.filter((r) => r.resultGroup === 'PRIMARY');
  const fartherRestaurants = restaurants.filter((r) => r.resultGroup === 'FARTHER_AWAY');

  return {
    dishes,
    primaryDishes,
    fartherDishes,
    restaurants,
    primaryRestaurants,
    fartherRestaurants,
    closeMatches,
    matchedTerm,
    matchedVia,
    isLoading,
    error,
    recentSearches,
    popularTerms,
    reload: () => void executeSearch(),
    clearRecent: () => void handleClearRecent(),
    removeRecent: (term: string) => void handleRemoveRecent(term),
  };
}
