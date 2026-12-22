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
  totalCount?: number;
  isBusy?: boolean;
  hasOffers?: boolean;
}

export interface SearchSuggestionItem {
  suggestionType: 'DISH' | 'RESTAURANT' | 'CUISINE' | 'RECENT';
  id: string | null;
  labelEn: string;
  labelSw: string;
  subtitleEn: string | null;
  subtitleSw: string | null;
  priceTzs: number | null;
  restaurantId: string | null;
  branchId: string | null;
  matchedVia: 'EXACT' | 'SYNONYM' | 'FUZZY' | null;
  score: number;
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
  maxEtaMin?: number;
  minRating?: number;
  openNow?: boolean;
  hasOffers?: boolean;
  dietaryTags?: string[];
  verifiedKitchen?: boolean;
  cuisineTypes?: string[];
  categoryKeywords?: string[];
  entity?: 'ALL' | 'DISHES' | 'RESTAURANTS';
  limit?: number;
  offset?: number;
}

export interface ExploreSearchResult {
  dishes: ExploreDishItem[];
  restaurants: DiscoveryFeedItem[];
  matchedTerm: string | null;
  matchedVia: 'EXACT' | 'SYNONYM' | 'FUZZY' | null;
  dishesTotalCount: number;
  restaurantsTotalCount: number;
}
