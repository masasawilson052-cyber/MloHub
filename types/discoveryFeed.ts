export type DiscoveryServiceMode = 'DELIVERY' | 'PICKUP';

export type DiscoveryFeedSort =
  | 'RECOMMENDED'
  | 'NEAREST'
  | 'FASTEST'
  | 'CHEAPEST'
  | 'PRICE_LOW'
  | 'TOP_RATED';

export interface DiscoveryFeedFilters {
  maxPriceTzs?: number;
  maxDistanceM?: number;
  maxEtaMin?: number;
  minRating?: number;
  openNow?: boolean;
  verifiedKitchen?: boolean;
  hasOffer?: boolean;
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

export interface ActiveBranchOffer {
  branchId: string;
  promotionId: string;
  restaurantId: string | null;
  ownerType: 'PLATFORM' | 'RESTAURANT';
  kind: 'SPEND_X_SAVE_Y' | 'FREE_DELIVERY' | 'DISH_DEAL' | 'FIRST_ORDER_AT_RESTAURANT' | 'PLATFORM_VOUCHER';
  audience: string;
  minSubtotalTzs: number;
  discountPercent: number | null;
  discountFixedTzs: number | null;
  maxDiscountTzs: number | null;
  menuItemId: string | null;
  originalPriceTzs: number | null;
  dealPriceTzs: number | null;
  code: string | null;
  titleEn: string | null;
  titleSw: string | null;
  labelEn: string;
  labelSw: string;
}

export interface HomeOrderAgainDishItem {
  menuItemId: string;
  itemName: string;
  quantity: number;
  priceTzs: number | null;
  photoCardUrl: string | null;
  isAvailable: boolean;
  isSoldOutToday: boolean;
  hasModifiers: boolean;
}

export interface HomeOrderAgainItem {
  orderId: string;
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  branchId: string;
  totalTzs: number;
  createdAt: string;
  items: HomeOrderAgainDishItem[];
}

export interface HomeFeedData {
  service: DiscoveryServiceMode;
  newNearYou: DiscoveryFeedItem[];
  popularDishes: HomePopularDish[];
  orderAgain: HomeOrderAgainItem[];
  rightNowDishes: HomePopularDish[];
  under5000Dishes: HomePopularDish[];
  offersNearYou: DiscoveryFeedItem[];
  restaurants: DiscoveryFeedItem[];
  fartherAway: DiscoveryFeedItem[];
  nextCursor: string | null;
  generatedAt: string;
}
