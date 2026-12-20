import { DiscoveryFeedItem, DiscoveryServiceMode, HomeFeedData } from '../types/discoveryFeed';

const STATIC_RESTAURANT_COVER =
  'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=640&auto=format&fit=webp&q=75';

export function getStaticHomeShellSeed(service: DiscoveryServiceMode): HomeFeedData {
  const heroRestaurant: DiscoveryFeedItem = {
    branchId: '1',
    restaurantId: '1',
    restaurantName: 'Mama Lishe Kitchen',
    slug: 'mama-lishe-kitchen',
    cuisine: 'Swahili',
    coverImageUrl: STATIC_RESTAURANT_COVER,
    coverCardUrl: STATIC_RESTAURANT_COVER,
    logoUrl: null,
    areaLabel: 'Masaki',
    branchName: 'Masaki',
    branchLat: -6.754,
    branchLng: 39.283,
    distanceM: 1200,
    canDeliver: true,
    deliveryFeeFromTzs: service === 'PICKUP' ? 0 : 2000,
    etaMin: 20,
    etaMax: 30,
    openNow: true,
    nextOpenAt: null,
    operationalMode: 'OPEN',
    isPaused: false,
    isBusy: false,
    minPriceTzs: 5000,
    rating: 4.8,
    reviewsCount: 120,
    isNew: false,
    kitchenVerified: true,
    healthLevel: 'GOOD',
    pickupEnabled: true,
    deliveryEnabled: true,
    dineInEnabled: true,
    resultGroup: 'PRIMARY',
    rankPosition: 1,
    nextCursor: null,
  };

  return {
    service,
    restaurants: [heroRestaurant],
    fartherAway: [],
    newNearYou: [],
    popularDishes: [],
    orderAgain: [],
    rightNowDishes: [],
    under5000Dishes: [],
    offersNearYou: [],
    nextCursor: null,
    generatedAt: '2026-12-20T00:00:00.000Z',
  };
}
