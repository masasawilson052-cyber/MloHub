import { DiscoveryFeedItem } from '../../types/discoveryFeed';
import { ExploreDishItem } from '../../types/exploreSearch';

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
