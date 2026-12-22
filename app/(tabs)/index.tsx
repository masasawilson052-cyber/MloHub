import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
  Platform,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Header } from '../../components/Header';
import { serverNow } from '../../utils/eatTime';
import { HomeSearchAndModeBar } from '../../components/discovery/HomeSearchAndModeBar';
import { CategoryGrid } from '../../components/discovery/CategoryGrid';
import { NewNearYouRow } from '../../components/discovery/NewNearYouRow';
import { PopularNearYouRow } from '../../components/discovery/PopularNearYouRow';
import { HomeSmartRails } from '../../components/discovery/HomeSmartRails';
import { ValueMealsLane } from '../../components/discovery/ValueMealsLane';
import { HomeStickyFilterBar } from '../../components/discovery/HomeStickyFilterBar';
import { HomeRestaurantFeedSection } from '../../components/discovery/HomeRestaurantFeedSection';
import { ActiveOrderBanner } from '../../components/orders/ActiveOrderBanner';
import { PlatformBanner } from '../../components/common/PlatformBanner';
import { PwaInstallBanner } from '../../components/common/PwaInstallBanner';
import { HomeModalsHost } from '../../components/discovery/HomeModalsHost';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { SectionHeader, EmptyState, Banner } from '../../components/ui';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { pickLocalized } from '../../i18n/translate';
import { useMloHubDB } from '../../context/DbContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useTheme } from '../../context/ThemeContext';
import { useHomeFeed } from '../../hooks/useHomeFeed';
import { useDiscoveryFeed } from '../../hooks/useDiscoveryFeed';
import { useActiveBranchOffers } from '../../hooks/useActiveBranchOffers';
import {
  DiscoveryFeedFilters,
  DiscoveryFeedSort,
  DiscoveryServiceMode,
} from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { AnalyticsService } from '../../services/AnalyticsService';

const DESKTOP_GRID_BREAKPOINT = 1024;
const DESKTOP_MAX_WIDTH = 1200;

export default function HomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t, language } = useLanguage();
  const { isAuthenticated } = useAuth();
  const {
    favorites,
    toggleFavorite,
    hasCompletedOnboarding,
    onboardingPrefLoaded,
    setOnboardingCompleted,
  } = useMloHubDB();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= DESKTOP_MIN_WIDTH;
  const isTwoCol = width >= DESKTOP_GRID_BREAKPOINT;

  const params = useLocalSearchParams<{ fresh?: string; welcome?: string }>();
  const isWeb = Platform.OS === 'web';
  const webParams = isWeb && typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const forceWelcome =
    params.welcome === '1' || params.fresh === '1' || webParams?.get('welcome') === '1' || webParams?.get('fresh') === '1';

  useEffect(() => {
    if (isWeb && (webParams?.get('fresh') === '1' || params.fresh === '1')) {
      try { window.localStorage.removeItem('@mlohub_onboarding_completed'); } catch {}
    }
  }, [params.fresh, isWeb]);

  const {
    location: customerLocation,
    isLocationModalOpen,
    setIsLocationModalOpen,
    openLocationSelector,
  } = useCustomerLocation();

  const [service, setService] = useState<DiscoveryServiceMode>('DELIVERY');
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState<DiscoveryFeedSort>('RECOMMENDED');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [under10kOnly, setUnder10kOnly] = useState(false);
  const [under3kmOnly, setUnder3kmOnly] = useState(false);
  const [verifiedKitchenOnly, setVerifiedKitchenOnly] = useState(false);
  const [isChoosingAreaFromWelcome, setIsChoosingAreaFromWelcome] = useState(false);
  const [dismissedWelcome, setDismissedWelcome] = useState(false);

  const shouldShowWelcome =
    Boolean(onboardingPrefLoaded) && !dismissedWelcome && (!hasCompletedOnboarding || forceWelcome) && !isAuthenticated && !isChoosingAreaFromWelcome;

  const currentLocationLabel = customerLocation.serviceAreaName
    ? `${customerLocation.serviceAreaName}, ${customerLocation.cityName || 'Dar es Salaam'}`
    : customerLocation.cityName || t('discoveryHeaderSelectArea');

  const homeFeed = useHomeFeed({
    latitude: customerLocation.latitude,
    longitude: customerLocation.longitude,
    service,
  });

  const hasActiveFilters = openNowOnly || under10kOnly || under3kmOnly || verifiedKitchenOnly;
  const isCustomQuery = sort !== 'RECOMMENDED' || hasActiveFilters;

  const restaurantFilters: DiscoveryFeedFilters = useMemo(
    () => ({
      openNow: openNowOnly || undefined,
      maxPriceTzs: under10kOnly ? 10000 : undefined,
      maxDistanceM: under3kmOnly ? 3000 : undefined,
      verifiedKitchen: verifiedKitchenOnly || undefined,
    }),
    [openNowOnly, under10kOnly, under3kmOnly, verifiedKitchenOnly]
  );

  const filteredFeed = useDiscoveryFeed({
    latitude: customerLocation.latitude,
    longitude: customerLocation.longitude,
    service,
    sort,
    filters: restaurantFilters,
    limit: 20,
    enabled: isCustomQuery,
  });

  const handleClearFilters = useCallback(() => {
    setSort('RECOMMENDED');
    setOpenNowOnly(false);
    setUnder10kOnly(false);
    setUnder3kmOnly(false);
    setVerifiedKitchenOnly(false);
  }, []);

  const navigateToExplore = (extraParams: Record<string, string | undefined> = {}) => {
    router.push({
      pathname: '/(tabs)/explore',
      params: {
        service,
        q: searchQuery.trim() || undefined,
        ward: customerLocation.serviceAreaName || undefined,
        ...extraParams,
      },
    });
  };

  const handleSearchSubmit = () => {
    AnalyticsService.trackEvent('SEARCH_STARTED', {
      query: searchQuery,
      neighborhood: customerLocation.serviceAreaName || undefined,
    });
    navigateToExplore();
  };

  const activeCachedAt = isCustomQuery ? filteredFeed.cachedAt : homeFeed.cachedAt;
  const activeShowingCached = isCustomQuery ? filteredFeed.isShowingCached : homeFeed.isShowingCached;
  const cachedMinutes = activeCachedAt ? Math.max(1, Math.round((serverNow() - activeCachedAt) / 60000)) : null;
  const cachedLabel =
    cachedMinutes != null
      ? cachedMinutes < 60
        ? t('discoveryUpdatedMinAgo').replace('{count}', String(cachedMinutes))
        : t('discoveryUpdatedHrAgo').replace('{count}', String(Math.round(cachedMinutes / 60)))
      : '';

  const newNearYou = homeFeed.data?.newNearYou ?? [];
  const popularDishes = homeFeed.data?.popularDishes ?? [];
  const primaryRestaurants = isCustomQuery ? filteredFeed.primary : (homeFeed.data?.restaurants ?? []);
  const fartherAway = isCustomQuery ? filteredFeed.fartherAway : (homeFeed.data?.fartherAway ?? []);
  const activeNextCursor = isCustomQuery ? filteredFeed.nextCursor : (homeFeed.data?.nextCursor ?? null);
  const activeIsLoading = isCustomQuery ? filteredFeed.isLoading : homeFeed.isLoading;
  const activeIsLoadingMore = isCustomQuery ? filteredFeed.isLoadingMore : homeFeed.isLoadingMore;
  const activeError = isCustomQuery ? filteredFeed.error : homeFeed.error;
  const activeLoadMore = isCustomQuery ? filteredFeed.loadMore : homeFeed.loadMore;
  const activeReload = isCustomQuery ? filteredFeed.reload : homeFeed.reload;
  const offersMap = useActiveBranchOffers(useMemo(() => primaryRestaurants.map((r) => r.branchId), [primaryRestaurants]));
  const offerLabelsByBranch = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [bid, list] of Object.entries(offersMap)) {
      if (list[0]) out[bid] = pickLocalized(language, list[0].labelEn, list[0].labelSw);
    }
    return out;
  }, [offersMap, language]);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!activeNextCursor || activeIsLoading || activeIsLoadingMore) return;
      const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
      if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 340) {
        void activeLoadMore();
      }
    },
    [activeIsLoading, activeIsLoadingMore, activeLoadMore, activeNextCursor]
  );

  const hasAnyHomeData =
    newNearYou.length > 0 || popularDishes.length > 0 || primaryRestaurants.length > 0 || fartherAway.length > 0;
  const tabBarInset = useTabBarInset();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {!isLargeScreen ? (
        <Header
          location={currentLocationLabel}
          onOpenLocation={openLocationSelector}
          onOpenProfile={() => router.push('/(tabs)/profile')}
        />
      ) : null}

      <ScrollView
        stickyHeaderIndices={[1]}
        onScroll={handleScroll}
        scrollEventThrottle={200}
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.desktopContainer,
          { paddingBottom: tabBarInset + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topSectionWrap}>
          {isLargeScreen ? (
            <View style={styles.desktopLocationRow}>
              <TouchableOpacity
                style={styles.desktopLocationPill}
                onPress={openLocationSelector}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Ionicons name="location" size={16} color={colors.primary} />
                <Text style={styles.desktopLocationText}>{currentLocationLabel}</Text>
                <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          ) : null}

          <HomeSearchAndModeBar
            service={service}
            onChangeService={setService}
            searchQuery={searchQuery}
            onChangeSearch={setSearchQuery}
            onSubmitSearch={handleSearchSubmit}
            onSelectSuggestion={(text) => {
              setSearchQuery(text);
              navigateToExplore({ q: text });
            }}
            onOpenLocation={openLocationSelector}
            areaName={customerLocation.serviceAreaName}
            latitude={customerLocation.latitude}
            longitude={customerLocation.longitude}
          />

          <CategoryGrid onSelectCategory={(cat) => navigateToExplore({ category: cat.id })} />
          <PlatformBanner />
          <PwaInstallBanner mode="customer" />
          <ActiveOrderBanner />

          {activeShowingCached && cachedLabel ? (
            <Banner
              variant="warning"
              title={t('discoveryOfflineCachedBanner')}
              message={cachedLabel}
              style={styles.cachedBanner}
            />
          ) : null}

          <HomeSmartRails data={homeFeed.data} isLoading={homeFeed.isLoading} />
          <ValueMealsLane
            lat={customerLocation.latitude}
            lng={customerLocation.longitude}
            service={service}
            onSelectRestaurant={(id) => router.push(`/restaurant/${id}` as any)}
          />

          <PopularNearYouRow
            dishes={popularDishes}
            isLoading={homeFeed.isLoading}
            onSeeAll={() => navigateToExplore()}
            onSelectDish={(dish) => router.push(`/restaurant/${dish.restaurantId}` as any)}
          />
          {!homeFeed.isLoading && newNearYou.length > 0 ? <NewNearYouRow restaurants={newNearYou} /> : null}

          <SectionHeader
            title={t('discoveryRestaurantsTitle')}
            subtitle={
              service === 'DELIVERY' ? t('discoveryRestaurantsSubDelivery') : t('discoveryRestaurantsSubPickup')
            }
            style={styles.restaurantsHeader}
          />
        </View>

        <View style={styles.stickyShell}>
          <HomeStickyFilterBar
            sort={sort}
            onChangeSort={setSort}
            openNowOnly={openNowOnly}
            onToggleOpenNow={() => setOpenNowOnly((v) => !v)}
            under10kOnly={under10kOnly}
            onToggleUnder10k={() => setUnder10kOnly((v) => !v)}
            under3kmOnly={under3kmOnly}
            onToggleUnder3km={() => setUnder3kmOnly((v) => !v)}
            verifiedKitchenOnly={verifiedKitchenOnly}
            onToggleVerifiedKitchen={() => setVerifiedKitchenOnly((v) => !v)}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={handleClearFilters}
          />
        </View>

        <View style={styles.feedWrap}>
          {!activeIsLoading && !activeError && !hasAnyHomeData && !isCustomQuery ? (
            <EmptyState
              title={t('discoveryEmptyDeliveryAreaTitle')}
              message={t('discoveryEmptyDeliveryAreaSub')}
              icon="restaurant-outline"
              actionTitle={t('discoveryChangeLocation')}
              onAction={openLocationSelector}
            />
          ) : (
            <HomeRestaurantFeedSection
              service={service}
              isTwoCol={isTwoCol}
              isLoading={activeIsLoading}
              isLoadingMore={activeIsLoadingMore}
              error={activeError}
              primaryRestaurants={primaryRestaurants}
              fartherAway={fartherAway}
              nextCursor={activeNextCursor}
              hasActiveFilters={hasActiveFilters}
              favorites={favorites}
              offerLabelsByBranch={offerLabelsByBranch}
              onToggleFavorite={(id) => void toggleFavorite(id)}
              onOpenRestaurant={(id) => router.push(`/restaurant/${id}` as any)}
              onRetry={activeReload}
              onClearFilters={handleClearFilters}
              onSwitchToTakeaway={() => setService('PICKUP')}
              onOpenLocation={openLocationSelector}
              onStartCustomMeal={() => router.push('/(tabs)/custom')}
              onLoadMore={() => void activeLoadMore()}
            />
          )}
        </View>
      </ScrollView>

      <HomeModalsHost
        isLocationModalOpen={isLocationModalOpen}
        onCloseLocationModal={() => {
          setIsLocationModalOpen(false);
          if (isChoosingAreaFromWelcome) setIsChoosingAreaFromWelcome(false);
        }}
        shouldShowWelcome={shouldShowWelcome}
        onChooseAreaFromWelcome={() => {
          setIsChoosingAreaFromWelcome(true);
          setIsLocationModalOpen(true);
        }}
        onCompleteWelcome={async () => {
          setDismissedWelcome(true);
          await setOnboardingCompleted(true);
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    scrollContent: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.xxxl },
    desktopContainer: { maxWidth: DESKTOP_MAX_WIDTH, width: '100%', alignSelf: 'center', paddingHorizontal: Spacing.xl },
    topSectionWrap: { gap: Spacing.xs },
    desktopLocationRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.xs },
    desktopLocationPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingVertical: Spacing.xs + 2,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.border,
    },
    desktopLocationText: { ...Typography.labelLarge, color: colors.textPrimary },
    cachedBanner: { marginBottom: Spacing.xs },
    restaurantsHeader: { paddingHorizontal: 0, marginTop: Spacing.xs, marginBottom: 0 },
    stickyShell: { backgroundColor: colors.background },
    feedWrap: { paddingTop: Spacing.xs },
  });
