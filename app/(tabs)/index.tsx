import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PlatformBanner } from '../../components/common/PlatformBanner';
import { PwaInstallBanner } from '../../components/common/PwaInstallBanner';
import { HomeModalsHost } from '../../components/home/HomeModalsHost';
import { AreaNotServedCard, useLaunchZones } from '../../components/home/AreaNotServedCard';
import { CravingRow } from '../../components/home/CravingRow';
import { HomeModeAndFilters } from '../../components/home/HomeModeAndFilters';
import { HomeSearchPill } from '../../components/home/HomeSearchPill';
import { HomeStatusLine } from '../../components/home/HomeStatusLine';
import { HomeTopBar } from '../../components/home/HomeTopBar';
import { NearYouFeed } from '../../components/home/NearYouFeed';
import { FlattenedOrderAgainDish } from '../../components/home/orderAgainHelpers';
import { OrderAgainRail } from '../../components/home/OrderAgainRail';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { ActiveOrderBanner } from '../../components/orders/ActiveOrderBanner';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { BrandedLoader } from '../../components/ui/BrandedLoader';
import { useBrandedLoaderDelay } from '../../hooks/useBrandedLoaderDelay';
import { useAuth } from '../../context/AuthContext';
import { useCartInteractionContext } from '../../context/CartInteractionContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useMloHubDB } from '../../context/DbContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useActiveBranchOffers } from '../../hooks/useActiveBranchOffers';
import { useDiscoveryFeed } from '../../hooks/useDiscoveryFeed';
import { useHomeFeed } from '../../hooks/useHomeFeed';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { pickLocalized } from '../../i18n/translate';
import { AnalyticsService } from '../../services/AnalyticsService';
import { analytics } from '../../services/analytics';
import { shouldShowAreaNotServedCard } from '../../components/waitlists/waitlistLogic';
import { ThemeColors } from '../../theme/palettes';
import { DiscoveryFeedFilters, DiscoveryServiceMode } from '../../types/discoveryFeed';

const DESKTOP_MAX_WIDTH = 1200;

export default function HomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t, language } = useLanguage();
  const { isAuthenticated } = useAuth();
  const { requestAddToCart } = useCartInteractionContext();
  const { isOnline } = useNetworkStatus();
  const { favorites, toggleFavorite, hasCompletedOnboarding, onboardingPrefLoaded, setOnboardingCompleted } = useMloHubDB();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const tabBarInset = useTabBarInset();

  const params = useLocalSearchParams<{ fresh?: string; welcome?: string }>();
  const isWeb = Platform.OS === 'web';
  const webParams = isWeb && typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const forceWelcome = params.welcome === '1' || params.fresh === '1' || webParams?.get('welcome') === '1' || webParams?.get('fresh') === '1';

  useEffect(() => {
    if (isWeb && (webParams?.get('fresh') === '1' || params.fresh === '1')) {
      try { window.localStorage.removeItem('@mlohub_onboarding_completed'); } catch {}
    }
  }, [params.fresh, isWeb]);

  const { location: customerLocation, isLocationModalOpen, setIsLocationModalOpen, openLocationSelector } = useCustomerLocation();
  const [service, setService] = useState<DiscoveryServiceMode>('DELIVERY');
  const [hasOfferOnly, setHasOfferOnly] = useState(false);
  const [under10kOnly, setUnder10kOnly] = useState(false);
  const [under30MinOnly, setUnder30MinOnly] = useState(false);
  const [rating45Only, setRating45Only] = useState(false);
  const [isChoosingAreaFromWelcome, setIsChoosingAreaFromWelcome] = useState(false);
  const [dismissedWelcome, setDismissedWelcome] = useState(false);
  const launchZones = useLaunchZones();
  const [browsingAnyway, setBrowsingAnyway] = useState(false);

  const shouldShowWelcome = Boolean(onboardingPrefLoaded) && !dismissedWelcome && (!hasCompletedOnboarding || forceWelcome) && !isAuthenticated && !isChoosingAreaFromWelcome;
  const addressLabel = customerLocation.serviceAreaName
    ? `${customerLocation.serviceAreaName}, ${customerLocation.cityName || 'Dar es Salaam'}`
    : customerLocation.cityName || t('discoveryHeaderSelectArea');

  const homeFeed = useHomeFeed({ latitude: customerLocation.latitude, longitude: customerLocation.longitude, service });
  const { shouldShowBrandedLoader, onBrandedTimeout } = useBrandedLoaderDelay(homeFeed.isLoading, Boolean(homeFeed.data));
  const hasActiveFilters = hasOfferOnly || under10kOnly || under30MinOnly || rating45Only;
  const filters: DiscoveryFeedFilters = useMemo(() => ({
    hasOffer: hasOfferOnly || undefined,
    maxPriceTzs: under10kOnly ? 10000 : undefined,
    maxEtaMin: under30MinOnly ? 30 : undefined,
    minRating: rating45Only ? 4.5 : undefined,
  }), [hasOfferOnly, under10kOnly, under30MinOnly, rating45Only]);

  const filteredFeed = useDiscoveryFeed({
    latitude: customerLocation.latitude, longitude: customerLocation.longitude, service, sort: 'RECOMMENDED', filters, limit: 20, enabled: hasActiveFilters,
  });

  const restaurants = hasActiveFilters ? filteredFeed.primary : (homeFeed.data?.restaurants ?? []);
  const activeIsLoading = hasActiveFilters ? filteredFeed.isLoading : homeFeed.isLoading;
  const activeIsLoadingMore = hasActiveFilters ? filteredFeed.isLoadingMore : homeFeed.isLoadingMore;
  const activeNextCursor = hasActiveFilters ? filteredFeed.nextCursor : (homeFeed.data?.nextCursor ?? null);
  const activeError = hasActiveFilters ? filteredFeed.error : homeFeed.error;
  const activeReload = hasActiveFilters ? filteredFeed.reload : homeFeed.reload;
  const activeLoadMore = hasActiveFilters ? filteredFeed.loadMore : homeFeed.loadMore;

  const offersMap = useActiveBranchOffers(useMemo(() => restaurants.map((r) => r.branchId), [restaurants]));
  const offerLabelsByBranch = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [bid, list] of Object.entries(offersMap)) if (list[0]) out[bid] = pickLocalized(language, list[0].labelEn, list[0].labelSw);
    return out;
  }, [offersMap, language]);

  const navigateToExplore = useCallback((extraParams: Record<string, string | undefined> = {}) => {
    router.push({ pathname: '/(tabs)/explore', params: { service, ward: customerLocation.serviceAreaName || undefined, ...extraParams } });
  }, [router, service, customerLocation.serviceAreaName]);

  const handleOrderAgainAdd = useCallback((dish: FlattenedOrderAgainDish, sourceRef: React.RefObject<View | null>) => {
    analytics.track('home_order_again_add', { menu_item_id: dish.menuItemId, restaurant_id: dish.restaurantId });
    void requestAddToCart({
      branchId: dish.branchId, restaurantId: dish.restaurantId, restaurantName: dish.restaurantName,
      dishId: dish.menuItemId, dishName: dish.itemName, priceTzs: dish.priceTzs, basePriceTzs: dish.priceTzs,
      imageUrl: dish.photoCardUrl ?? undefined, quantity: 1,
    }, { sourceRef });
  }, [requestAddToCart]);

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!activeNextCursor || activeIsLoading || activeIsLoadingMore) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 340) void activeLoadMore();
  }, [activeIsLoading, activeIsLoadingMore, activeLoadMore, activeNextCursor]);

  if (shouldShowBrandedLoader && !hasActiveFilters) {
    return <BrandedLoader areaName={customerLocation.serviceAreaName} onTimeout={onBrandedTimeout} />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        stickyHeaderIndices={[1]}
        onScroll={handleScroll}
        scrollEventThrottle={200}
        refreshControl={Platform.OS !== 'web' ? <RefreshControl refreshing={homeFeed.isRevalidating} onRefresh={() => { void activeReload(); }} tintColor={colors.primary} /> : undefined}
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopContainer, { paddingBottom: tabBarInset + 16 }]}
        showsVerticalScrollIndicator={false}
      >
        <View>
          {!isDesktop ? <HomeTopBar addressLabel={addressLabel} onPressAddress={openLocationSelector} onPressProfile={() => router.push('/(tabs)/profile' as any)} /> : null}
          <HomeSearchPill onPress={() => { AnalyticsService.trackEvent('SEARCH_STARTED', { neighborhood: customerLocation.serviceAreaName || undefined }); navigateToExplore(); }} />
        </View>
        <HomeModeAndFilters
          service={service}
          onChangeService={(next) => { setService(next); AnalyticsService.trackEvent('FILTER_APPLIED', { filterName: 'service', filterValue: next }); }}
          hasOfferOnly={hasOfferOnly} onToggleOffer={() => setHasOfferOnly((v) => !v)}
          under10kOnly={under10kOnly} onToggleUnder10k={() => setUnder10kOnly((v) => !v)}
          under30MinOnly={under30MinOnly} onToggleUnder30Min={() => setUnder30MinOnly((v) => !v)}
          rating45Only={rating45Only} onToggleRating45={() => setRating45Only((v) => !v)}
        />
        <View>
          <HomeStatusLine isRevalidating={homeFeed.isRevalidating} isOffline={!isOnline} hasSavedData={restaurants.length > 0} cachedAtMs={homeFeed.cachedAt} />
          <ActiveOrderBanner />
          <PlatformBanner />
          {Platform.OS === 'web' ? <PwaInstallBanner /> : null}
          {isAuthenticated ? (
            <OrderAgainRail orderAgain={homeFeed.data?.orderAgain ?? []} onSeeAll={() => router.push('/(tabs)/orders' as any)} onPressCard={(d) => router.push(`/restaurant/${d.restaurantId}` as any)} onPressAdd={handleOrderAgainAdd} />
          ) : null}
          <CravingRow onSelectCategory={(cat) => { AnalyticsService.trackEvent('FILTER_APPLIED', { filterName: 'category', filterValue: cat.id }); analytics.track('home_craving_tap', { category: cat.id }); navigateToExplore({ category: cat.id }); }} />
          {!activeIsLoading && shouldShowAreaNotServedCard({ areaName: customerLocation.serviceAreaName, zones: launchZones, feedItemCount: restaurants.length, browsingAnyway }) ? (
            <AreaNotServedCard
              areaName={customerLocation.serviceAreaName || customerLocation.cityName || 'Dar es Salaam'}
              openZones={launchZones.filter((z) => z.isOpen)} latitude={customerLocation.latitude} longitude={customerLocation.longitude}
              onChooseAnotherAddress={openLocationSelector} onSelectOpenZone={openLocationSelector}
              onBrowseAnyway={() => { setBrowsingAnyway(true); setService('PICKUP'); }}
            />
          ) : (
            <NearYouFeed
              restaurants={restaurants} service={service} offerLabelsByBranch={offerLabelsByBranch}
              isLoading={activeIsLoading} isOffline={!isOnline} error={activeError} favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onSelectRestaurant={(r) => { AnalyticsService.trackEvent('RESTAURANT_OPENED', { restaurantId: r.restaurantId, metadata: { branch_id: r.branchId, source: 'home_near_you' } }); router.push(`/restaurant/${r.restaurantId}` as any); }}
              onRetry={() => { void activeReload(); }} onSwitchToPickup={() => setService('PICKUP')} onChangeAddress={openLocationSelector}
            />
          )}
        </View>
      </ScrollView>
      <HomeModalsHost
        isLocationModalOpen={isLocationModalOpen}
        onCloseLocationModal={() => { setIsLocationModalOpen(false); if (isChoosingAreaFromWelcome) setIsChoosingAreaFromWelcome(false); }}
        shouldShowWelcome={shouldShowWelcome}
        onChooseAreaFromWelcome={() => { setIsChoosingAreaFromWelcome(true); setIsLocationModalOpen(true); }}
        onCompleteWelcome={async () => { setDismissedWelcome(true); await setOnboardingCompleted(true); }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.appBackground },
  scrollContent: { flexGrow: 1 },
  desktopContainer: { maxWidth: DESKTOP_MAX_WIDTH, width: '100%', alignSelf: 'center' },
});
