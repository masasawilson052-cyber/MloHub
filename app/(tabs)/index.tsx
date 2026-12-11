import React, { useState, useEffect, useMemo } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';

import { Header } from '../../components/Header';
import { HeroSearchBar } from '../../components/discovery/HeroSearchBar';
import { DishCard } from '../../components/discovery/DishCard';
import { DishCardSkeleton } from '../../components/discovery/DishCardSkeleton';
import { CustomMealBanner } from '../../components/CustomMealBanner';
import { ActiveOrderBanner } from '../../components/orders/ActiveOrderBanner';
import { PlatformBanner } from '../../components/common/PlatformBanner';
import { PwaInstallBanner } from '../../components/common/PwaInstallBanner';
import { LocationModal } from '../../components/LocationModal';
import { WelcomeSheet } from '../../components/WelcomeSheet';
import { CategoryGrid } from '../../components/discovery/CategoryGrid';
import { NewNearYouRow } from '../../components/discovery/NewNearYouRow';
import { ReservationModal } from '../../components/ReservationModal';
import { RestaurantCard } from '../../components/RestaurantCard';
import { ServiceCard } from '../../components/ServiceCard';
import { Restaurant, NewRestaurantNearYou } from '../../types/domain';
import { GrowthRepository } from '../../repositories/growth.repository';
import { EmptyState } from '../../components/ui/EmptyState';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useMloHubDB } from '../../context/DbContext';
import { DiscoveryService } from '../../services/DiscoveryService';
import { DishDiscoveryResult } from '../../types/discovery';
import { AnalyticsService } from '../../services/AnalyticsService';
import { OfflineCacheService } from '../../services/offlineCache.service';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useCustomerLocation } from '../../context/CustomerLocationContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

let colors: ThemeColors = lightColors;

export default function HomeScreen() {
  const { colors: _tc } = useTheme(); colors = _tc; styles = createStyles(colors);
  const router = useRouter();
  const { t, language } = useLanguage();
  const { user, profile, isAuthenticated } = useAuth();
  const {
    restaurants: dbRestaurants,
    favorites,
    toggleFavorite,
    loading,
    hasCompletedOnboarding,
    onboardingPrefLoaded,
    setOnboardingCompleted,
  } = useMloHubDB();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const params = useLocalSearchParams<{ fresh?: string; welcome?: string }>();
  const isWeb = Platform.OS === 'web';
  const webWelcome = isWeb && typeof window !== 'undefined' && (
    new URLSearchParams(window.location.search).get('welcome') === '1' ||
    new URLSearchParams(window.location.search).get('fresh') === '1'
  );
  const forceWelcome = params.welcome === '1' || params.fresh === '1' || Boolean(webWelcome);

  useEffect(() => {
    if (isWeb && typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('fresh') === '1' || params.fresh === '1')) {
      try {
        window.localStorage.removeItem('@mlohub_onboarding_completed');
      } catch {}
    }
  }, [params.fresh, isWeb]);

  // First-time visitor welcome sheet & area selection coordination
  const [isChoosingAreaFromWelcome, setIsChoosingAreaFromWelcome] = useState(false);
  const [dismissedWelcome, setDismissedWelcome] = useState(false);

  const shouldShowWelcome =
    Boolean(onboardingPrefLoaded) &&
    !dismissedWelcome &&
    (!hasCompletedOnboarding || forceWelcome) &&
    !isAuthenticated &&
    !isChoosingAreaFromWelcome;

  const handleChooseAreaFromWelcome = () => {
    setIsChoosingAreaFromWelcome(true);
    setIsLocationModalOpen(true);
  };

  const handleLocationModalClose = () => {
    setIsLocationModalOpen(false);
    if (isChoosingAreaFromWelcome) {
      setIsChoosingAreaFromWelcome(false);
    }
  };

  const handleWelcomeDismiss = async () => {
    setDismissedWelcome(true);
    await setOnboardingCompleted(true);
  };

  // Search and Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQuickBudget, setSelectedQuickBudget] = useState<number | undefined>(undefined);
  const [selectedQuickDistance, setSelectedQuickDistance] = useState<number | undefined>(undefined);
  const [isOpenNowOnly, setIsOpenNowOnly] = useState(false);

  // Discovery Dishes & New Near You State
  const [popularDishes, setPopularDishes] = useState<DishDiscoveryResult[]>([]);
  const [recommendedDishes, setRecommendedDishes] = useState<DishDiscoveryResult[]>([]);
  const [newNearYou, setNewNearYou] = useState<NewRestaurantNearYou[]>([]);
  const [isLoadingDishes, setIsLoadingDishes] = useState(true);
  const [comparedDishes, setComparedDishes] = useState<DishDiscoveryResult[]>([]);
  const { isOnline } = useNetworkStatus();
  const [cachedRestaurants, setCachedRestaurants] = useState<Restaurant[]>([]);
  const [restaurantsCachedAt, setRestaurantsCachedAt] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    OfflineCacheService.getRestaurants<Restaurant>().then((cached) => {
      if (active && cached && cached.data.length > 0) {
        setCachedRestaurants(cached.data);
        setRestaurantsCachedAt(cached.updatedAt);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (dbRestaurants && dbRestaurants.length > 0) {
      setRestaurantsCachedAt(Date.now());
      void OfflineCacheService.saveRestaurants(dbRestaurants);
    }
  }, [dbRestaurants]);

  const effectiveRestaurants =
    dbRestaurants && dbRestaurants.length > 0 ? dbRestaurants : cachedRestaurants;
  const showingCachedRestaurants =
    (!isOnline || !dbRestaurants || dbRestaurants.length === 0) &&
    cachedRestaurants.length > 0 &&
    restaurantsCachedAt !== null;

  // Authoritative Customer Location
  const {
    location: customerLocation,
    isLocationModalOpen,
    setIsLocationModalOpen,
    openLocationSelector,
  } = useCustomerLocation();

  const currentLocation = customerLocation.serviceAreaName
    ? `${customerLocation.serviceAreaName}, ${customerLocation.cityName || 'Dar es Salaam'}`
    : (customerLocation.cityName || profile?.location || user?.location || 'Dar es Salaam');

  // Reservation Modal
  const [selectedReserveRestaurant, setSelectedReserveRestaurant] = useState<Restaurant | null>(null);

  // Load Popular and Recommended Dishes on Mount / Location Change
  useEffect(() => {
    let isMounted = true;
    setIsLoadingDishes(true);

    Promise.all([
      DiscoveryService.getPopularDishes({
        neighborhood: customerLocation.serviceAreaName || currentLocation,
        latitude: customerLocation.latitude,
        longitude: customerLocation.longitude,
      }),
      DiscoveryService.getRecommendedDishes({
        neighborhood: customerLocation.serviceAreaName || currentLocation,
        latitude: customerLocation.latitude,
        longitude: customerLocation.longitude,
      }),
      GrowthRepository.getNewRestaurantsNearYou({
        latitude: customerLocation.latitude,
        longitude: customerLocation.longitude,
        limit: 12,
      }).catch(() => []),
    ])
      .then(([pop, rec, newSpots]) => {
        if (isMounted) {
          setPopularDishes(pop);
          setRecommendedDishes(rec);
          setNewNearYou(newSpots);
          setIsLoadingDishes(false);
        }
      })
      .catch((err) => {
        console.warn('HomeScreen: Failed to load discovery dishes:', err);
        if (isMounted) setIsLoadingDishes(false);
      });

    return () => {
      isMounted = false;
    };
  }, [customerLocation.serviceAreaName, customerLocation.cityName, customerLocation.latitude, customerLocation.longitude]);

  const handleSearchSubmit = () => {
    AnalyticsService.trackEvent('SEARCH_STARTED', {
      query: searchQuery,
      neighborhood: customerLocation.serviceAreaName || currentLocation,
      filterValue: selectedQuickBudget,
    });

    router.push({
      pathname: '/(tabs)/explore',
      params: {
        q: searchQuery,
        budget: selectedQuickBudget ? String(selectedQuickBudget) : undefined,
        dist: selectedQuickDistance ? String(selectedQuickDistance) : undefined,
        openNow: isOpenNowOnly ? 'true' : undefined,
        neighborhood: customerLocation.serviceAreaName || currentLocation,
        lat: customerLocation.latitude ? String(customerLocation.latitude) : undefined,
        lng: customerLocation.longitude ? String(customerLocation.longitude) : undefined,
      },
    });
  };

  const toggleCompare = (dish: DishDiscoveryResult) => {
    setComparedDishes((prev) => {
      const exists = prev.some((d) => d.menuItemId === dish.menuItemId);
      if (exists) {
        return prev.filter((d) => d.menuItemId !== dish.menuItemId);
      }
      if (prev.length >= 4) {
        alert('You can compare up to 4 dishes at a time.');
        return prev;
      }
      return [...prev, dish];
    });
  };

  const handleOpenCompare = () => {
    if (comparedDishes.length >= 2) {
      router.push({
        pathname: '/compare' as any,
        params: {
          dishes: JSON.stringify(comparedDishes),
        },
      });
    }
  };

  const quickFilterKeys = [
    { id: 'b-10k', label: '≤ 10K TZS', budget: 10000 },
    { id: 'b-12k', label: '≤ 12K TZS', budget: 12000 },
    { id: 'd-3km', label: '≤ 3 km', distance: 3 },
    { id: 'd-5km', label: '≤ 5 km', distance: 5 },
    { id: 'open', label: 'Open Now', openNow: true },
  ];

  const handleQuickFilterPress = (item: typeof quickFilterKeys[0]) => {
    if (item.budget) {
      setSelectedQuickBudget((prev) => (prev === item.budget ? undefined : item.budget));
    }
    if (item.distance) {
      setSelectedQuickDistance((prev) => (prev === item.distance ? undefined : item.distance));
    }
    if (item.openNow) {
      setIsOpenNowOnly((prev) => !prev);
    }
  };

  const whyBenefits = [
    {
      id: 'b1',
      title: t('why1Title'),
      desc: t('why1Desc'),
      icon: '✓',
    },
    {
      id: 'b2',
      title: t('why2Title'),
      desc: t('why2Desc'),
      icon: '★',
    },
    {
      id: 'b3',
      title: t('why3Title'),
      desc: t('why3Desc'),
      icon: '♨',
    },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header: Visible only on mobile/tablet below DESKTOP_MIN_WIDTH */}
      {width < DESKTOP_MIN_WIDTH && (
        <Header
          location={currentLocation}
          onOpenLocation={openLocationSelector}
          onOpenProfile={() => router.push('/(tabs)/profile')}
        />
      )}

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isLargeScreen && styles.largeScreenContainer]}
        showsVerticalScrollIndicator={false}
      >
        <PlatformBanner />
        <PwaInstallBanner mode="customer" />
        <ActiveOrderBanner />

        {/* HERO FOOD DISCOVERY SECTION */}
        <View style={styles.heroSection}>
          <View style={styles.eyebrowBadge}>
            <View style={styles.pulsingDot} />
            <Text style={styles.eyebrowText}>
              {language === 'sw' ? 'UGUNDUZI WA CHAKULA KWANZA' : 'FOOD-FIRST DISCOVERY'}
            </Text>
          </View>

          <Text style={styles.heroHeading}>
            {language === 'sw' ? 'Ungependa Kula Nini Leo?' : 'What do you want to eat?'}
          </Text>

          <Text style={styles.heroSub}>
            {language === 'sw'
              ? (customerLocation.latitude && customerLocation.longitude
                  ? `Tafuta vyakula halisi na bei zilizothibitishwa karibu nawe (${customerLocation.serviceAreaName || customerLocation.cityName || 'ulipo'}).`
                  : `Tafuta vyakula halisi na bei zilizothibitishwa ndani ya ${customerLocation.serviceAreaName || customerLocation.cityName || 'Dar es Salaam'}.`)
              : (customerLocation.latitude && customerLocation.longitude
                  ? `Discover real dishes and verified prices near you (${customerLocation.serviceAreaName || customerLocation.cityName || 'your location'}).`
                  : `Discover real dishes and verified prices in ${customerLocation.serviceAreaName || customerLocation.cityName || 'Dar es Salaam'}.`)}
          </Text>

          {/* Hero Search Bar */}
          <View style={styles.searchBarWrapper}>
            <HeroSearchBar
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmit={handleSearchSubmit}
              latitude={customerLocation.latitude}
              longitude={customerLocation.longitude}
              placeholder={language === 'sw' ? 'Tafuta chakula (mf. Chicken Biryani, Chipsi Kuku)...' : 'Search food (e.g. Chicken Biryani, Chipsi Kuku)...'}
              onSelectSuggestion={(sug) => {
                setSearchQuery(sug.text);
                router.push({
                  pathname: '/(tabs)/explore',
                  params: {
                    q: sug.text,
                    neighborhood: customerLocation.serviceAreaName || currentLocation,
                    lat: customerLocation.latitude ? String(customerLocation.latitude) : undefined,
                    lng: customerLocation.longitude ? String(customerLocation.longitude) : undefined,
                  },
                });
              }}
            />
          </View>

          {/* Quick Filter Chips */}
          <View style={styles.quickChipsRow}>
            {quickFilterKeys.map((f) => {
              const isSelected =
                (f.budget && selectedQuickBudget === f.budget) ||
                (f.distance && selectedQuickDistance === f.distance) ||
                (f.openNow && isOpenNowOnly);

              return (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.quickChip, isSelected && styles.quickChipActive]}
                  onPress={() => handleQuickFilterPress(f)}
                  accessibilityRole="button"
                >
                  <Text style={[styles.quickChipText, isSelected && styles.quickChipTextActive]}>
                    {isSelected ? '✓ ' : ''}{f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 1-Tap Category Grid (Fast Craving Discovery) */}
          <CategoryGrid />
        </View>

        {/* NEW NEAR YOU ROW (Open & unpaused new restaurants, ordered by distance) */}
        <NewNearYouRow
          restaurants={newNearYou}
          language={language === 'sw' ? 'sw' : 'en'}
        />

        {/* SECTION 1: POPULAR DISHES NEAR YOU */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>
              {language === 'sw' ? 'INAYOPENDWA ZAIDI' : 'POPULAR DISHES NEARBY'}
            </Text>
            <Text style={styles.sectionTitle}>
              {language === 'sw'
                ? (currentLocation ? `Vyakula Maarufu ${currentLocation}` : 'Vyakula Maarufu')
                : (currentLocation ? `Popular in ${currentLocation}` : 'Popular Dishes')}
            </Text>
          </View>
          <TouchableOpacity onPress={() => router.push({ pathname: '/(tabs)/explore', params: { neighborhood: currentLocation || undefined } })}>
            <Text style={styles.seeAllText}>{language === 'sw' ? 'Ona Zaidi →' : 'See All →'}</Text>
          </TouchableOpacity>
        </View>

        {isLoadingDishes ? (
          <View>
            <DishCardSkeleton />
            <DishCardSkeleton />
          </View>
        ) : popularDishes.length > 0 ? (
          popularDishes.slice(0, 4).map((dish, idx) => (
            <DishCard
              key={dish.menuItemId}
              dish={dish}
              onToggleCompare={toggleCompare}
              isCompared={comparedDishes.some((d) => d.menuItemId === dish.menuItemId)}
              priority={idx < 2 ? 'high' : 'normal'}
              isAboveFold={idx < 2}
            />
          ))
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyCardText}>
              {currentLocation ? `No dishes found near ${currentLocation}.` : 'No dishes found.'}
            </Text>
          </View>
        )}

        {/* CUSTOM MEAL FEATURE BANNER */}
        <CustomMealBanner onStartRequest={() => router.push('/(tabs)/custom')} />

        {/* SECTION 2: MORE DISHES NEARBY */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>
              {language === 'sw' ? 'VYAKULA VINGINE KARIBU' : 'MORE DISHES NEARBY'}
            </Text>
            <Text style={styles.sectionTitle}>
              {language === 'sw' ? 'Chakula Chenye Ubora wa Juu' : 'Top Quality & Freshness'}
            </Text>
          </View>
        </View>

        {isLoadingDishes ? (
          <DishCardSkeleton />
        ) : recommendedDishes.length > 0 ? (
          recommendedDishes.slice(0, 4).map((dish) => (
            <DishCard
              key={dish.menuItemId}
              dish={dish}
              onToggleCompare={toggleCompare}
              isCompared={comparedDishes.some((d) => d.menuItemId === dish.menuItemId)}
              priority="low"
              isAboveFold={false}
            />
          ))
        ) : null}

        {/* SECTION 3: FEATURED RESTAURANTS */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>{t('popularEyebrow')}</Text>
            <Text style={styles.sectionTitle}>{t('popularTitle')}</Text>
            {showingCachedRestaurants && restaurantsCachedAt ? (
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.warning, marginTop: 2 }}>
                {OfflineCacheService.formatUpdatedAgo(restaurantsCachedAt, language)}
              </Text>
            ) : null}
          </View>
        </View>

        {loading && effectiveRestaurants.length === 0 ? (
          <DishCardSkeleton />
        ) : dbRestaurants && dbRestaurants.length > 0 ? (
          dbRestaurants.slice(0, 3).map((restaurant) => (
            <RestaurantCard
              key={restaurant.id}
              restaurant={restaurant as any}
              isFavorite={favorites.includes(restaurant.id)}
              onToggleFavorite={() => toggleFavorite(restaurant.id)}
              onViewMenu={() => router.push(`/restaurant/${restaurant.id}`)}
              onReserve={() => setSelectedReserveRestaurant(restaurant as any)}
              priority="low"
              isAboveFold={false}
            />
          ))
        ) : cachedRestaurants.length > 0 ? (
          cachedRestaurants.slice(0, 3).map((restaurant) => (
            <RestaurantCard
              key={restaurant.id}
              restaurant={restaurant as any}
              isFavorite={favorites.includes(restaurant.id)}
              onToggleFavorite={() => toggleFavorite(restaurant.id)}
              onViewMenu={() => router.push(`/restaurant/${restaurant.id}`)}
              onReserve={() => setSelectedReserveRestaurant(restaurant as any)}
              priority="low"
              isAboveFold={false}
            />
          ))
        ) : (
          <EmptyState
            title={language === 'sw' ? 'Hakuna migahawa kwa sasa' : 'No restaurants available'}
            message={language === 'sw' ? 'Migahawa itaonekana hapa mara itakapopatikana.' : 'Restaurants will appear here once available.'}
            icon="restaurant-outline"
          />
        )}

        {/* WHY MLOHUB */}
        <View style={styles.whySection}>
          <Text style={styles.sectionEyebrow}>{t('whyEyebrow')}</Text>
          <Text style={styles.whyHeading}>{t('whyHeading')}</Text>

          <View style={styles.whyGrid}>
            {whyBenefits.map((b) => (
              <View key={b.id} style={styles.whyCard}>
                <View style={styles.whyIconBadge}>
                  <Text style={styles.whyIconText}>{b.icon}</Text>
                </View>
                <Text style={styles.whyCardTitle}>{b.title}</Text>
                <Text style={styles.whyCardDesc}>{b.desc}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* FLOATING COMPARE BAR (Appears when 2+ dishes selected) */}
      {comparedDishes.length >= 2 ? (
        <View style={styles.floatingCompareBar}>
          <View style={styles.floatingCompareLeft}>
            <Text style={styles.floatingCompareEmoji}>⚖️</Text>
            <Text style={styles.floatingCompareText}>
              {comparedDishes.length} {comparedDishes.length === 1 ? 'Dish' : 'Dishes'} Selected
            </Text>
          </View>
          <TouchableOpacity style={styles.floatingCompareBtn} onPress={handleOpenCompare}>
            <Text style={styles.floatingCompareBtnText}>Compare Now ➔</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Location Modal */}
      <LocationModal
        visible={isLocationModalOpen}
        onClose={handleLocationModalClose}
      />

      {/* Welcome Sheet for First-Time Visitors (One-Screen Onboarding) */}
      <WelcomeSheet
        visible={shouldShowWelcome}
        onStart={handleWelcomeDismiss}
        onClose={handleWelcomeDismiss}
        onChooseArea={handleChooseAreaFromWelcome}
      />

      {/* Table Reservation Modal */}
      <ReservationModal
        visible={selectedReserveRestaurant !== null}
        restaurant={selectedReserveRestaurant as any}
        onClose={() => setSelectedReserveRestaurant(null)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: 80,
  },
  largeScreenContainer: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  heroSection: {
    marginBottom: Spacing.xl,
  },
  eyebrowBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radii.full,
    alignSelf: 'flex-start',
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  pulsingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  heroHeading: {
    fontSize: 24,
    fontWeight: '900',
    color: colors.textPrimary,
    lineHeight: 30,
    marginBottom: Spacing.xs,
  },
  heroSub: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: Spacing.md,
  },
  searchBarWrapper: {
    marginBottom: Spacing.sm,
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: colors.surfaceInteractive,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  quickChipTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: Spacing.md,
    marginTop: Spacing.sm,
  },
  sectionEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primaryLight,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    paddingBottom: 2,
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    padding: Spacing.lg,
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  emptyCardText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  whySection: {
    marginTop: Spacing.xl,
    paddingTop: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  whyHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: Spacing.md,
  },
  whyGrid: {
    gap: Spacing.sm,
  },
  whyCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
    ...Shadows.sm,
  },
  whyIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  whyIconText: {
    fontSize: 14,
    color: colors.primary,
    fontWeight: '800',
  },
  whyCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  whyCardDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  floatingCompareBar: {
    position: 'absolute',
    bottom: 20,
    left: Spacing.lg,
    right: Spacing.lg,
    backgroundColor: colors.primaryDark,
    borderRadius: Radii.full,
    paddingVertical: 12,
    paddingHorizontal: Spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    ...Shadows.lg,
    zIndex: 1000,
  },
  floatingCompareLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  floatingCompareEmoji: {
    fontSize: 20,
    marginRight: 8,
  },
  floatingCompareText: {
    color: colors.onPrimary,
    fontWeight: '700',
    fontSize: 13,
  },
  floatingCompareBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radii.full,
  },
  floatingCompareBtnText: {
    color: colors.onPrimary,
    fontWeight: '800',
    fontSize: 12,
  },
});
let styles = createStyles(lightColors);
