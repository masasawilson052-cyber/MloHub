import { DiscoveryServiceMode } from './discoveryFeed';

export interface RestaurantPageDayHours {
  dayOfWeek: number;
  opensAt: string | null;
  closesAt: string | null;
  isClosed: boolean;
}

export interface RestaurantPageDish {
  id: string;
  nameEn: string;
  nameSw: string;
  descriptionEn: string | null;
  descriptionSw: string | null;
  priceTzs: number;
  photoUrl: string | null;
  photoCardUrl: string | null;
  isAvailable: boolean;
  isSoldOutToday: boolean;
  remainingToday: number | null;
  hasModifiers: boolean;
}

export interface RestaurantPageMostOrderedDish extends RestaurantPageDish {
  rank: number;
}

export interface RestaurantPageCategory {
  id: string;
  nameEn: string;
  nameSw: string;
  displayOrder: number;
  dishes: RestaurantPageDish[];
}

export interface RestaurantPageReview {
  id: string;
  rating: number;
  comment: string | null;
  authorName: string;
  createdAt: string;
}

export interface RestaurantPageData {
  status: 'OK' | 'NOT_AVAILABLE' | 'NOT_FOUND';
  errorCode: string | null;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    cuisine: string;
    description: string | null;
    coverImageUrl: string | null;
    coverCardUrl: string | null;
    logoUrl: string | null;
    isVerified: boolean;
    kitchenVerified: boolean;
    isNew: boolean;
    areaLabel: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  branch: {
    id: string;
    name: string;
    areaLabel: string | null;
    ward: string | null;
    district: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    operationalMode: string;
    isPaused: boolean;
    pausedUntil: string | null;
    isBusy: boolean;
    busyUntil: string | null;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    dineInEnabled: boolean;
  } | null;
  hours: {
    openNow: boolean;
    nextOpenAt: string | null;
    isPaused: boolean;
    isBusy: boolean;
    today: RestaurantPageDayHours | null;
    week: RestaurantPageDayHours[];
  };
  serviceFacts: {
    service: DiscoveryServiceMode;
    canDeliver: boolean;
    deliveryFeeFromTzs: number | null;
    minOrderTzs: number;
    etaMin: number;
    etaMax: number;
    distanceM: number | null;
    busyExtraMinutes: number;
    handoffMinutes: number;
    deliveryRadiusM: number | null;
    pickupEtaMin: number;
    pickupEtaMax: number;
  };
  mostOrdered: RestaurantPageMostOrderedDish[];
  categories: RestaurantPageCategory[];
  reviews: {
    average: number | null;
    count: number;
    recent: RestaurantPageReview[];
  };
  reservationsEnabled: boolean;
  customMealsEnabled: boolean;
  generatedAt: string;
}
