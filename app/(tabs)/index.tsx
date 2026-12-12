import React, { useState, useEffect, useMemo } from 'react';
import { ScrollView, View, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';

import { Header } from '../../components/Header';
import { HomeHeroSection } from '../../components/discovery/HomeHeroSection';
import { NewNearYouRow } from '../../components/discovery/NewNearYouRow';
import { DiscoveryFeedCard } from '../../components/discovery/DiscoveryFeedCard';
import { PopularDishCard } from '../../components/discovery/PopularDishCard';
import { FeedCardSkeleton, PopularDishSkeleton } from '../../components/discovery/FeedCardSkeleton';
import { CustomMealBanner } from '../../components/CustomMealBanner';
import { ActiveOrderBanner } from '../../components/orders/ActiveOrderBanner';
import { PlatformBanner } from '../../components/common/PlatformBanner';
import { PwaInstallBanner } from '../../components/common/PwaInstallBanner';
import { LocationModal } from '../../components/LocationModal';
import { WelcomeSheet } from '../../components/WelcomeSheet';
import { ReservationModal } from '../../components/ReservationModal';
import { SectionHeader, EmptyState, ErrorState, Banner, Button } from '../../components/ui';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useMloHubDB } from '../../context/DbContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useTheme } from '../../context/ThemeContext';
import { useHomeFeed } from '../../hooks/useHomeFeed';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { AnalyticsService } from '../../services/AnalyticsService';

export default function HomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t } = useLanguage();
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
  const isTwoCol = width >= 900;

  const params = useLocalSearchParams<{ fresh?: string; welcome?: string }>();
  const isWeb = Platform.OS === 'web';
  const webWelcome =
    isWeb &&
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('welcome') === '1' ||
      new URLSearchParams(window.location.search).get('fresh') === '1');
  const forceWelcome = params.welcome === '1' || params.fresh === '1' || Boolean(webWelcome);

  useEffect(() => {
    if (
      isWeb &&
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('fresh') === '1' || params.fresh === '1')
    ) {
      try {
        window.localStorage.removeItem('@mlohub_onboarding_completed');
      } catch {}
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
  const [isChoosingAreaFromWelcome, setIsChoosingAreaFromWelcome] = useState(false);
  const [dismissedWelcome, setDismissedWelcome] = useState(false);
  const [reserveTarget, setReserveTarget] = useState<DiscoveryFeedItem | null>(null);

  const shouldShowWelcome =
    Boolean(onboardingPrefLoaded) &&
    !dismissedWelcome &&
    (!hasCompletedOnboarding || forceWelcome) &&
    !isAuthenticated &&
    !isChoosingAreaFromWelcome;

  const currentLocationLabel = customerLocation.serviceAreaName
    ? `${customerLocation.serviceAreaName}, ${customerLocation.cityName || 'Dar es Salaam'}`
    : customerLocation.cityName || t('selectArea');

  const homeFeed = useHomeFeed({
    latitude: customerLocation.latitude,
    longitude: customerLocation.longitude,
    service,
  });

  const handleChooseAreaFromWelcome = () => {
    setIsChoosingAreaFromWelcome(true);
    setIsLocationModalOpen(true);
  };

  const handleLocationModalClose = () => {
    setIsLocationModalOpen(false);
    if (isChoosingAreaFromWelcome) setIsChoosingAreaFromWelcome(false);
  };

  const handleWelcomeClose = async () => {
    setDismissedWelcome(true);
    await setOnboardingCompleted(true);
  };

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

  const cachedMinutes = homeFeed.cachedAt
    ? Math.max(1, Math.round((Date.now() - homeFeed.cachedAt) / 60000))
    : null;
  const cachedLabel =
    cachedMinutes != null
      ? cachedMinutes < 60
        ? t('discoveryUpdatedMinAgo').replace('{count}', String(cachedMinutes))
        : t('discoveryUpdatedHrAgo').replace('{count}', String(Math.round(cachedMinutes / 60)))
      : '';

  const newNearYou = homeFeed.data?.newNearYou ?? [];
  const popularDishes = homeFeed.data?.popularDishes ?? [];
  const primaryRestaurants = homeFeed.data?.restaurants ?? [];
  const fartherAway = homeFeed.data?.fartherAway ?? [];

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
        contentContainerStyle={[styles.scrollContent, isLargeScreen && styles.desktopContainer]}
        showsVerticalScrollIndicator={false}
      >
        <PlatformBanner />
        <PwaInstallBanner mode="customer" />
        <ActiveOrderBanner />

        {homeFeed.isShowingCached && cachedLabel ? (
          <Banner
            variant="warning"
            title={t('discoveryOfflineCachedBanner')}
            message={cachedLabel}
            style={styles.cachedBanner}
          />
        ) : null}

        <HomeHeroSection
          service={service}
          onChangeService={setService}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          onSubmitSearch={handleSearchSubmit}
          onSelectSuggestion={(text) => {
            setSearchQuery(text);
            navigateToExplore({ q: text });
          }}
          onQuickFilter={navigateToExplore}
          onOpenLocation={openLocationSelector}
          areaName={customerLocation.serviceAreaName}
          latitude={customerLocation.latitude}
          longitude={customerLocation.longitude}
        />

        {!homeFeed.isLoading && newNearYou.length > 0 ? (
          <NewNearYouRow restaurants={newNearYou} />
        ) : null}

        <SectionHeader
          title={t('discoveryPopularDishesTitle')}
          subtitle={t('discoveryPopularDishesSub')}
          actionText={t('discoverySeeAll')}
          onAction={() => navigateToExplore()}
          style={styles.sectionHeader}
        />

        {homeFeed.isLoading ? (
          <PopularDishSkeleton count={3} />
        ) : popularDishes.length > 0 ? (
          <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
            {popularDishes.map((dish, idx) => (
              <View key={dish.menuItemId} style={isTwoCol ? styles.twoColItem : undefined}>
                <PopularDishCard
                  dish={dish}
                  onPress={() => router.push(`/restaurant/${dish.restaurantId}` as any)}
                  priority={idx < 2 ? 'high' : 'normal'}
                  isAboveFold={idx < 2}
                />
              </View>
            ))}
          </View>
        ) : null}

        <CustomMealBanner onStartRequest={() => router.push('/(tabs)/custom')} />

        <SectionHeader
          title={t('discoveryRestaurantsTitle')}
          subtitle={
            service === 'DELIVERY'
              ? t('discoveryRestaurantsSubDelivery')
              : t('discoveryRestaurantsSubPickup')
          }
          actionText={t('discoverySeeAll')}
          onAction={() => navigateToExplore()}
          style={styles.sectionHeader}
        />

        {homeFeed.isLoading ? (
          <FeedCardSkeleton count={3} />
        ) : homeFeed.error ? (
          <ErrorState
            title={t('discoveryErrorTitle')}
            message={homeFeed.error}
            retryTitle={t('discoveryErrorRetry')}
            onRetry={homeFeed.reload}
          />
        ) : primaryRestaurants.length > 0 ? (
          <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
            {primaryRestaurants.map((item, idx) => (
              <View key={item.branchId} style={isTwoCol ? styles.twoColItem : undefined}>
                <DiscoveryFeedCard
                  item={item}
                  service={service}
                  isFavorite={favorites.includes(item.restaurantId)}
                  onToggleFavorite={() => void toggleFavorite(item.restaurantId)}
                  onPress={() => router.push(`/restaurant/${item.restaurantId}` as any)}
                  onReserve={item.dineInEnabled ? () => setReserveTarget(item) : undefined}
                  priority={idx < 2 ? 'high' : 'normal'}
                  isAboveFold={idx < 2}
                />
              </View>
            ))}
          </View>
        ) : fartherAway.length === 0 ? (
          <EmptyState
            title={t('discoveryEmptyTitle')}
            message={t('discoveryEmptySubtitle')}
            icon="restaurant-outline"
            actionTitle={t('discoveryServicePickup')}
            onAction={() => setService('PICKUP')}
          />
        ) : null}

        {!homeFeed.isLoading && service === 'DELIVERY' && fartherAway.length > 0 ? (
          <View style={styles.fartherSection}>
            <SectionHeader
              title={t('discoveryFartherAwayTitle')}
              subtitle={t('discoveryFartherAwaySub')}
              style={styles.sectionHeader}
            />
            <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
              {fartherAway.map((item) => (
                <View key={item.branchId} style={isTwoCol ? styles.twoColItem : undefined}>
                  <DiscoveryFeedCard
                    item={item}
                    service="PICKUP"
                    isFavorite={favorites.includes(item.restaurantId)}
                    onToggleFavorite={() => void toggleFavorite(item.restaurantId)}
                    onPress={() => router.push(`/restaurant/${item.restaurantId}` as any)}
                  />
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {!homeFeed.isLoading && (primaryRestaurants.length > 0 || fartherAway.length > 0) ? (
          <Button
            title={t('discoverySeeAll')}
            variant="secondary"
            onPress={() => navigateToExplore()}
            style={styles.seeAllButton}
          />
        ) : null}
      </ScrollView>

      <LocationModal visible={isLocationModalOpen} onClose={handleLocationModalClose} />

      <WelcomeSheet
        visible={shouldShowWelcome}
        onChooseArea={handleChooseAreaFromWelcome}
        onStart={handleWelcomeClose}
        onClose={handleWelcomeClose}
      />

      {reserveTarget ? (
        <ReservationModal
          visible={Boolean(reserveTarget)}
          restaurant={{
            id: reserveTarget.restaurantId,
            name: reserveTarget.restaurantName,
            cuisine: reserveTarget.cuisine,
            neighborhood: reserveTarget.areaLabel || '',
          } as any}
          onClose={() => setReserveTarget(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.xxxl,
    },
    desktopContainer: {
      maxWidth: 1180,
      width: '100%',
      alignSelf: 'center',
      paddingHorizontal: Spacing.xl,
    },
    cachedBanner: {
      marginBottom: Spacing.md,
    },
    sectionHeader: {
      paddingHorizontal: 0,
      marginTop: Spacing.md,
      marginBottom: Spacing.sm,
    },
    singleCol: {
      gap: Spacing.xs,
    },
    twoColGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    twoColItem: {
      width: '48.5%',
    },
    fartherSection: {
      marginTop: Spacing.lg,
    },
    seeAllButton: {
      marginTop: Spacing.md,
      marginBottom: Spacing.xl,
    },
  });
