import { DiscoveryRepository } from '../../repositories/discovery.repository';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ExploreDishItem, ExploreSearchParams, ExploreSearchResult } from '../../types/exploreSearch';

export interface GroupedMixedResults {
  primaryRestaurants: DiscoveryFeedItem[];
  fartherRestaurants: DiscoveryFeedItem[];
  mostOrderedDishes: ExploreDishItem[];
  cheapestDishes: ExploreDishItem[];
  morePrimaryDishes: ExploreDishItem[];
  fartherDishes: ExploreDishItem[];
  hasFartherAway: boolean;
}

export function groupMixedResults(
  dishes: ExploreDishItem[],
  restaurants: DiscoveryFeedItem[]
): GroupedMixedResults {
  const primaryRestaurants = restaurants.filter((r) => r.resultGroup !== 'FARTHER_AWAY');
  const fartherRestaurants = restaurants.filter((r) => r.resultGroup === 'FARTHER_AWAY');

  const primaryDishes = dishes.filter((d) => d.resultGroup !== 'FARTHER_AWAY');
  const fartherDishes = dishes.filter((d) => d.resultGroup === 'FARTHER_AWAY');

  const mostOrderedDishes = primaryDishes.slice(0, 3);
  const usedIds = new Set(mostOrderedDishes.map((d) => d.menuItemId));

  const cheapestDishes = primaryDishes
    .filter((d) => !usedIds.has(d.menuItemId))
    .slice()
    .sort((a, b) => a.priceTzs - b.priceTzs)
    .slice(0, 2);

  for (const d of cheapestDishes) {
    usedIds.add(d.menuItemId);
  }

  const morePrimaryDishes = primaryDishes.filter((d) => !usedIds.has(d.menuItemId));

  return {
    primaryRestaurants,
    fartherRestaurants,
    mostOrderedDishes,
    cheapestDishes,
    morePrimaryDishes,
    fartherDishes,
    hasFartherAway: fartherRestaurants.length > 0 || fartherDishes.length > 0,
  };
}

export function getRestaurantWhyMatchedTerm(
  restaurant: DiscoveryFeedItem,
  query: string,
  matchedDishes: ExploreDishItem[]
): string | null {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) return null;
  if (restaurant.restaurantName.toLowerCase().includes(cleanQuery)) {
    return null;
  }
  const hit = matchedDishes.find((d) => d.restaurantId === restaurant.restaurantId);
  if (hit) {
    return hit.matchedTerm || hit.nameEn;
  }
  if (restaurant.cuisine && restaurant.cuisine.toLowerCase().includes(cleanQuery)) {
    return restaurant.cuisine;
  }
  return null;
}

export function pickLocalized(language: string, en: string | null | undefined, sw?: string | null): string {
  if (language === 'sw' && sw && sw.trim()) {
    return sw;
  }
  return en || sw || '';
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

export function extractDidYouMeanTerm(
  query: string,
  suggestions: Array<{ suggestionType?: string; labelEn?: string; labelSw?: string; term?: string }>
): string | null {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return null;
  const maxDist = Math.max(2, Math.floor(q.length / 2));
  let bestWord: string | null = null;
  let bestDist = maxDist + 1;

  for (const s of suggestions) {
    if (s.suggestionType === 'ALL') continue;
    const text = `${s.labelEn || ''} ${s.labelSw || ''} ${s.term || ''}`.toLowerCase();
    for (const raw of text.split(/[^a-z0-9]+/)) {
      if (raw.length < 3 || raw === q) continue;
      const d = editDistance(q, raw);
      if (d < bestDist) {
        bestDist = d;
        bestWord = raw;
      }
    }
  }
  return bestWord;
}

export async function retryExploreTypoIfNeeded(
  res: ExploreSearchResult,
  params: ExploreSearchParams,
  fallbackMeta: { lat: number | null; lng: number | null; service: DiscoveryServiceMode }
): Promise<ExploreSearchResult> {
  const q = (params.query || '').trim();
  if (res.dishes.length > 0 || res.restaurants.length > 0 || q.length < 3) return res;
  const suggestList = await DiscoveryRepository.suggestSearch(
    q, fallbackMeta.lat, fallbackMeta.lng, fallbackMeta.service, 5
  ).catch(() => []);
  const corrected = extractDidYouMeanTerm(q, suggestList);
  if (!corrected) return res;
  const retried = await DiscoveryRepository.searchExplore({ ...params, query: corrected });
  return retried.dishes.length > 0 || retried.restaurants.length > 0
    ? { ...retried, matchedVia: 'FUZZY', matchedTerm: corrected }
    : res;
}
