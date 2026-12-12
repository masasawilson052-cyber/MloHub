export type DiscoveryServiceMode = 'DELIVERY' | 'PICKUP';

export type DiscoveryFeedSort =
  | 'RECOMMENDED'
  | 'NEAREST'
  | 'FASTEST'
  | 'CHEAPEST'
  | 'TOP_RATED';

export interface DiscoveryFeedFilters {
  maxPriceTzs?: number;
  maxDistanceM?: number;
  openNow?: boolean;
  verifiedKitchen?: boolean;
  cuisine?: string;
  query?: string;
  ward?: string;
}

export interface DiscoveryFeedItem {
  branchId: string;
  restaurantId: string;
  restaurantName: string;
  slug: string;
  cuisine: string;
  coverImageUrl: string | null;
  coverCardUrl: string | null;
  logoUrl: string | null;
  areaLabel: string | null;
  branchName: string;
  branchLat: number | null;
  branchLng: number | null;
  distanceM: number | null;
  canDeliver: boolean;
  deliveryFeeFromTzs: number | null;
  etaMin: number;
  etaMax: number;
  openNow: boolean;
  nextOpenAt: string | null;
  operationalMode: string;
  isPaused: boolean;
  isBusy: boolean;
  minPriceTzs: number | null;
  rating: number | null;
  reviewsCount: number;
  isNew: boolean;
  kitchenVerified: boolean;
  healthLevel: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  dineInEnabled: boolean;
  resultGroup: 'PRIMARY' | 'FARTHER_AWAY';
  rankPosition: number;
  nextCursor: string | null;
}

export interface HomePopularDish {
  menuItemId: string;
  nameEn: string;
  nameSw: string;
  descriptionEn: string | null;
  descriptionSw: string | null;
  photoUrl: string | null;
  photoCardUrl: string | null;
  priceTzs: number;
  restaurantId: string;
  restaurantName: string;
  branchId: string;
  areaLabel: string | null;
  cuisine: string;
  distanceM: number | null;
  etaMin: number;
  etaMax: number;
  deliveryFeeFromTzs: number | null;
  rating: number | null;
  restaurantRating: number | null;
  restaurantReviewsCount: number;
  kitchenVerified: boolean;
  orders14d: number;
  remainingToday: number | null;
  isSoldOutToday: boolean;
  priceVerifiedAt: string | null;
  isPriceVerified: boolean;
}

export interface DiscoveryFeedPage {
  primary: DiscoveryFeedItem[];
  fartherAway: DiscoveryFeedItem[];
  all: DiscoveryFeedItem[];
  nextCursor: string | null;
}

export interface HomeFeedData {
  service: DiscoveryServiceMode;
  newNearYou: DiscoveryFeedItem[];
  popularDishes: HomePopularDish[];
  restaurants: DiscoveryFeedItem[];
  fartherAway: DiscoveryFeedItem[];
  nextCursor: string | null;
  generatedAt: string;
}
