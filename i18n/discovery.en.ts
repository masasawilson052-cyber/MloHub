export const DISCOVERY_EN = {
  // Service mode toggle
  discoveryServiceDelivery: 'Delivery',
  discoveryServicePickup: 'Takeaway',
  discoveryModeToggleLabel: 'Order mode',

  // Hero & Home sections
  discoveryEyebrow: 'FRESH & VERIFIED NEAR YOU',
  discoveryHeroTitle: 'What do you want to eat today?',
  discoveryHeroSubWithArea: 'Real menus and live availability near {area}.',
  discoveryHeroSubDefault: 'Choose your area to see the nearest open restaurants.',
  discoveryChooseLocationCta: 'Choose your area',
  discoverySearchPlaceholder: 'Search dishes, cuisines, or areas...',

  // Home sections
  discoveryNewNearYouEyebrow: 'NEW ON MLOHUB',
  discoveryNewNearYouTitle: 'New near you',
  discoveryPopularDishesEyebrow: 'ORDERED MOST RECENTLY',
  discoveryPopularDishesTitle: 'Popular dishes near you',
  discoveryPopularDishesSub: 'Open kitchens with dishes in stock right now',
  discoveryRestaurantsEyebrow: 'NEAREST OPEN KITCHENS',
  discoveryRestaurantsTitle: 'Restaurants near you',
  discoveryRestaurantsSubDelivery: 'Delivering to your area first',
  discoveryRestaurantsSubPickup: 'Ready for takeaway near you',
  discoveryFartherAwayTitle: 'Farther away — takeaway only',
  discoveryFartherAwaySub: 'Outside delivery distance, available for self-pickup',
  discoverySeeAll: 'See all',
  discoveryLoadMore: 'Load more restaurants',

  // Sorts
  discoverySortRecommended: 'Recommended',
  discoverySortNearest: 'Nearest',
  discoverySortFastest: 'Fastest',
  discoverySortCheapest: 'Cheapest',
  discoverySortTopRated: 'Top rated',

  // Filters
  discoveryFilterOpenNow: 'Open now',
  discoveryFilterVerifiedKitchen: 'Verified kitchen',
  discoveryFilterUnder10k: 'Under TZS 10,000',
  discoveryFilterUnder15k: 'Under TZS 15,000',
  discoveryFilterWithin3km: 'Within 3 km',
  discoveryFilterWithin5km: 'Within 5 km',
  discoveryFilterClearAll: 'Clear filters',
  discoveryFilterCountLabel: 'Filters',
  discoveryAllCuisines: 'All cuisines',
  discoveryViewList: 'List',
  discoveryViewMap: 'Map',

  // Cards & Badges
  discoveryBadgeNew: 'New',
  discoveryBadgeOpen: 'Open',
  discoveryBadgeBusy: 'Busy',
  discoveryBadgeClosed: 'Closed',
  discoveryBadgePaused: 'Paused',
  discoveryBadgeVerifiedKitchen: 'Verified kitchen',
  discoveryBadgeTakeawayOnly: 'Takeaway only',
  discoveryOpensAt: 'Opens {time}',
  discoveryDeliveryFrom: 'Delivery from TZS {amount}',
  discoveryFreeDelivery: 'Free delivery',
  discoveryMealsFrom: 'From TZS {amount}',
  discoveryEtaWindow: '{min}–{max} min',
  discoveryReviewsCount: '{count} reviews',
  discoveryOrdersRecent: '{count} recent orders',
  discoveryViewMenu: 'View menu',
  discoveryReserveTable: 'Reserve',

  // Caching & States
  discoveryOfflineCachedBanner: 'Showing saved restaurants while offline',
  discoveryUpdatedMinAgo: 'Updated {count} min ago',
  discoveryUpdatedHrAgo: 'Updated {count} hr ago',
  discoveryEmptyTitle: 'No matching restaurants nearby',
  discoveryEmptySubtitle: 'Try clearing a filter, switching to Takeaway, or choosing another area.',
  discoveryErrorTitle: 'Could not load nearby restaurants',
  discoveryErrorRetry: 'Try again',
  discoveryCompareLimitToast: 'You can compare up to 4 dishes at a time.',
  discoveryCompareBarCount: 'Compare {count} dishes',
  discoveryResultsCount: '{count} places found',
  discoveryNoLocationPrompt: 'Set your area for exact distance and delivery times',
} as const;

export type DiscoveryTranslations = Record<keyof typeof DISCOVERY_EN, string>;
