import { DiscoveryFeedItem, DiscoveryServiceMode } from './discoveryFeed';
import { ExploreSort } from './discovery';

export interface ExploreDishItem {
  menuItemId: string;
  nameEn: string;
  nameSw: string;
  descriptionEn: string | null;
  descriptionSw: string | null;
  imageUrl: string | null;
  photoCardUrl: string | null;
  priceTzs: number;
  restaurantId: string;
  restaurantName: string;
  restaurantLogo: string | null;
  cuisine: string;
  branchId: string;
  areaLabel: string | null;
  distanceM: number | null;
  etaMin: number;
  etaMax: number;
  canDeliver: boolean;
  deliveryFeeFromTzs: number | null;
  resultGroup: 'PRIMARY' | 'FARTHER_AWAY';
  isOpenNow: boolean;
  nextOpenAt: string | null;
  rating: number | null;
  reviewsCount: number;
  kitchenVerified: boolean;
  isNew: boolean;
  freshnessTier: string;
  freshnessLabel: string;
  matchedTerm: string | null;
  matchedVia: 'EXACT' | 'SYNONYM' | 'FUZZY' | null;
}

export interface PopularSearchTerm {
  termEn: string;
  termSw: string;
  orderCount: number;
}

export interface ExploreSearchParams {
  query?: string;
  latitude?: number | null;
  longitude?: number | null;
  ward?: string | null;
  service: DiscoveryServiceMode;
  sort: ExploreSort;
  maxPriceTzs?: number;
  maxDistanceKm?: number;
  openNow?: boolean;
  verifiedKitchen?: boolean;
  cuisineTypes?: string[];
  categoryKeywords?: string[];
  limit?: number;
  offset?: number;
}

export interface ExploreSearchResult {
  dishes: ExploreDishItem[];
  restaurants: DiscoveryFeedItem[];
  matchedTerm: string | null;
  matchedVia: 'EXACT' | 'SYNONYM' | 'FUZZY' | null;
}
