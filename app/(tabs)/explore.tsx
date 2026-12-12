import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ExploreControlsBar } from '../../components/discovery/ExploreControlsBar';
import { DiscoveryFeedCard } from '../../components/discovery/DiscoveryFeedCard';
import { FeedCardSkeleton } from '../../components/discovery/FeedCardSkeleton';
import { GoogleMapView } from '../../components/GoogleMapView';
import { SectionHeader, Button, EmptyState, ErrorState, Banner } from '../../components/ui';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useLanguage } from '../../context/LanguageContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useTheme } from '../../context/ThemeContext';
import { useMloHubDB } from '../../context/DbContext';
import { useDiscoveryFeed } from '../../hooks/useDiscoveryFeed';
import { getCategoryById } from '../../config/foodCategories';
import {
  DiscoveryFeedFilters,
  DiscoveryFeedSort,
  DiscoveryServiceMode,
} from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { AnalyticsService } from '../../services/AnalyticsService';

export default function ExploreScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= DESKTOP_MIN_WIDTH;
  const isTwoCol = width >= 900;

  const { favorites, toggleFavorite } = useMloHubDB();
  const { location: customerLocation } = useCustomerLocation();

  const params = useLocalSearchParams<{
    q?: string;
    budget?: string;
    dist?: string;
    openNow?: string;
    verifiedKitchen?: string;
    service?: string;
    mode?: string;
    category?: string;
    ward?: string;
  }>();

  const [service, setService] = useState<DiscoveryServiceMode>(
    params.service === 'PICKUP' ? 'PICKUP' : 'DELIVERY'
  );
  const [sort, setSort] = useState<DiscoveryFeedSort>('RECOMMENDED');
  const [viewMode, setViewMode] = useState<'list' | 'map'>(params.mode === 'map' ? 'map' : 'list');
  const [searchInput, setSearchInput] = useState(params.q || '');
  const [committedQuery, setCommittedQuery] = useState(params.q || '');
  const [maxPriceTzs, setMaxPriceTzs] = useState<number | undefined>(
    params.budget ? Number(params.budget) : undefined
  );
  const [maxDistanceKm, setMaxDistanceKm] = useState<number | undefined>(
    params.dist ? Number(params.dist) : undefined
  );
  const [openNowOnly, setOpenNowOnly] = useState(params.openNow === 'true');
  const [verifiedKitchenOnly, setVerifiedKitchenOnly] = useState(params.verifiedKitchen === 'true');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | undefined>(params.category);

  useEffect(() => {
    if (params.service === 'PICKUP' || params.service === 'DELIVERY') setService(params.service);
    if (params.q !== undefined) {
      setSearchInput(params.q);
      setCommittedQuery(params.q);
    }
    if (params.budget !== undefined) setMaxPriceTzs(params.budget ? Number(params.budget) : undefined);
    if (params.dist !== undefined) setMaxDistanceKm(params.dist ? Number(params.dist) : undefined);
    if (params.openNow !== undefined) setOpenNowOnly(params.openNow === 'true');
    if (params.verifiedKitchen !== undefined) setVerifiedKitchenOnly(params.verifiedKitchen === 'true');
    setSelectedCategoryId(params.category || undefined);
  }, [
    params.service,
    params.q,
    params.budget,
    params.dist,
    params.openNow,
    params.verifiedKitchen,
    params.category,
  ]);

  const activeCategory = selectedCategoryId ? getCategoryById(selectedCategoryId) : undefined;

  const filters: DiscoveryFeedFilters = useMemo(() => {
    const cuisineToken = activeCategory
      ? activeCategory.cuisineTypes?.[0] || activeCategory.labelEn
      : undefined;
    return {
      query: committedQuery.trim() || undefined,
      cuisine: cuisineToken,
      maxPriceTzs,
      maxDistanceM: maxDistanceKm != null ? Math.round(maxDistanceKm * 1000) : undefined,
      openNow: openNowOnly || undefined,
      verifiedKitchen: verifiedKitchenOnly || undefined,
      ward: params.ward || customerLocation.serviceAreaName || undefined,
    };
  }, [
    activeCategory,
    committedQuery,
    maxPriceTzs,
    maxDistanceKm,
    openNowOnly,
    verifiedKitchenOnly,
    params.ward,
    customerLocation.serviceAreaName,
  ]);

  const feed = useDiscoveryFeed({
    latitude: customerLocation.latitude,
    longitude: customerLocation.longitude,
    service,
    sort,
    filters,
    limit: 20,
  });

  const hasActiveFilters = Boolean(
    committedQuery.trim() ||
      maxPriceTzs != null ||
      maxDistanceKm != null ||
      openNowOnly ||
      verifiedKitchenOnly ||
      selectedCategoryId
  );

  const handleClearFilters = () => {
    setSearchInput('');
    setCommittedQuery('');
    setMaxPriceTzs(undefined);
    setMaxDistanceKm(undefined);
    setOpenNowOnly(false);
    setVerifiedKitchenOnly(false);
    setSelectedCategoryId(undefined);
    router.setParams({
      q: undefined as any,
      budget: undefined as any,
      dist: undefined as any,
      openNow: undefined as any,
      verifiedKitchen: undefined as any,
      category: undefined as any,
    });
  };

  const handleSearchSubmit = () => {
    setCommittedQuery(searchInput);
    AnalyticsService.trackEvent('SEARCH_STARTED', {
      query: searchInput,
      neighborhood: customerLocation.serviceAreaName || undefined,
    });
  };

  const mapRestaurants = useMemo(
    () =>
      feed.all
        .filter((r) => r.branchLat != null && r.branchLng != null)
        .map((r) => ({
          id: r.restaurantId,
          name: r.restaurantName,
          cuisine: r.cuisine,
          neighborhood: r.areaLabel || '',
          rating: r.rating ?? undefined,
          isOpen: r.openNow,
          lat: r.branchLat!,
          lng: r.branchLng!,
        })),
    [feed.all]
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isLargeScreen && styles.desktopContainer]}
        showsVerticalScrollIndicator={false}
      >
        <ExploreControlsBar
          service={service}
          onChangeService={setService}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          searchInput={searchInput}
          onChangeSearch={setSearchInput}
          onSubmitSearch={handleSearchSubmit}
          onSelectSuggestion={(text) => {
            setSearchInput(text);
            setCommittedQuery(text);
          }}
          sort={sort}
          onChangeSort={setSort}
          activeCategory={activeCategory}
          onClearCategory={() => {
            setSelectedCategoryId(undefined);
            router.setParams({ category: undefined as any });
          }}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly((v) => !v)}
          verifiedKitchenOnly={verifiedKitchenOnly}
          onToggleVerifiedKitchen={() => setVerifiedKitchenOnly((v) => !v)}
          maxPriceTzs={maxPriceTzs}
          onToggleUnder10k={() => setMaxPriceTzs((prev) => (prev === 10000 ? undefined : 10000))}
          maxDistanceKm={maxDistanceKm}
          onToggleDistance={(km) => setMaxDistanceKm((prev) => (prev === km ? undefined : km))}
          hasActiveFilters={hasActiveFilters}
          onClearAll={handleClearFilters}
          latitude={customerLocation.latitude}
          longitude={customerLocation.longitude}
        />

        {feed.isShowingCached ? (
          <Banner
            variant="warning"
            title={t('discoveryOfflineCachedBanner')}
            message={t('discoveryRestaurantsSubDelivery')}
            style={styles.cachedBanner}
          />
        ) : null}

        {feed.isLoading ? (
          <FeedCardSkeleton count={4} />
        ) : feed.error ? (
          <ErrorState
            title={t('discoveryErrorTitle')}
            message={feed.error}
            retryTitle={t('discoveryErrorRetry')}
            onRetry={feed.reload}
          />
        ) : viewMode === 'map' ? (
          <View style={styles.mapWrap}>
            <GoogleMapView
              restaurants={mapRestaurants as any}
              height={520}
              onSelectRestaurant={(r: any) => router.push(`/restaurant/${r.id}` as any)}
            />
          </View>
        ) : feed.all.length === 0 ? (
          <EmptyState
            title={t('discoveryEmptyTitle')}
            message={t('discoveryEmptySubtitle')}
            icon="search-outline"
            actionTitle={hasActiveFilters ? t('discoveryFilterClearAll') : t('discoveryServicePickup')}
            onAction={hasActiveFilters ? handleClearFilters : () => setService('PICKUP')}
          />
        ) : (
          <View>
            <Text style={styles.resultsCount}>
              {t('discoveryResultsCount').replace('{count}', String(feed.all.length))}
            </Text>

            {feed.primary.length > 0 ? (
              <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                {feed.primary.map((item, idx) => (
                  <View key={item.branchId} style={isTwoCol ? styles.twoColItem : undefined}>
                    <DiscoveryFeedCard
                      item={item}
                      service={service}
                      isFavorite={favorites.includes(item.restaurantId)}
                      onToggleFavorite={() => void toggleFavorite(item.restaurantId)}
                      onPress={() => router.push(`/restaurant/${item.restaurantId}` as any)}
                      priority={idx < 2 ? 'high' : 'normal'}
                      isAboveFold={idx < 2}
                    />
                  </View>
                ))}
              </View>
            ) : null}

            {service === 'DELIVERY' && feed.fartherAway.length > 0 ? (
              <View style={styles.fartherSection}>
                <SectionHeader
                  title={t('discoveryFartherAwayTitle')}
                  subtitle={t('discoveryFartherAwaySub')}
                  style={styles.sectionHeader}
                />
                <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                  {feed.fartherAway.map((item) => (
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

            {feed.nextCursor ? (
              <Button
                title={t('discoveryLoadMore')}
                variant="secondary"
                loading={feed.isLoadingMore}
                onPress={() => void feed.loadMore()}
                style={styles.loadMoreBtn}
              />
            ) : null}
          </View>
        )}
      </ScrollView>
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
    resultsCount: {
      ...Typography.labelLarge,
      color: colors.textSecondary,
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
    sectionHeader: {
      paddingHorizontal: 0,
      marginBottom: Spacing.sm,
    },
    loadMoreBtn: {
      marginTop: Spacing.md,
    },
    mapWrap: {
      height: 520,
      borderRadius: Spacing.md,
      overflow: 'hidden',
    },
  });
