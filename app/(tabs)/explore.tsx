import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Header } from '../../components/Header';
import { LocationModal } from '../../components/LocationModal';
import { ExploreControlsBar, ExploreEntityTab } from '../../components/discovery/ExploreControlsBar';
import { ExploreDishCard } from '../../components/discovery/ExploreDishCard';
import { ExploreRecentAndPopular } from '../../components/discovery/ExploreRecentAndPopular';
import { ExploreZeroResults } from '../../components/discovery/ExploreZeroResults';
import { DiscoveryFeedCard } from '../../components/discovery/DiscoveryFeedCard';
import { FeedCardSkeleton } from '../../components/discovery/FeedCardSkeleton';
import { GoogleMapView } from '../../components/GoogleMapView';
import { SectionHeader, ErrorState } from '../../components/ui';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useLanguage } from '../../context/LanguageContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useTheme } from '../../context/ThemeContext';
import { useMloHubDB } from '../../context/DbContext';
import { useExploreSearch } from '../../hooks/useExploreSearch';
import { getCategoryById } from '../../config/foodCategories';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ExploreSort } from '../../types/discovery';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { AnalyticsService } from '../../services/AnalyticsService';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';

const DESKTOP_GRID_BREAKPOINT = 1024;
const DESKTOP_MAX_WIDTH = 1200;

export default function ExploreScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= DESKTOP_MIN_WIDTH;
  const isTwoCol = width >= DESKTOP_GRID_BREAKPOINT;

  const { favorites, toggleFavorite } = useMloHubDB();
  const {
    location: customerLocation,
    isLocationModalOpen,
    setIsLocationModalOpen,
    openLocationSelector,
  } = useCustomerLocation();

  const params = useLocalSearchParams<{
    q?: string;
    budget?: string;
    dist?: string;
    openNow?: string;
    verifiedKitchen?: string;
    service?: string;
    mode?: string;
    tab?: string;
    category?: string;
    ward?: string;
  }>();

  const [service, setService] = useState<DiscoveryServiceMode>(params.service === 'PICKUP' ? 'PICKUP' : 'DELIVERY');
  const [sort, setSort] = useState<ExploreSort>('RECOMMENDED');
  const [viewMode, setViewMode] = useState<'list' | 'map'>(params.mode === 'map' ? 'map' : 'list');
  const [activeTab, setActiveTab] = useState<ExploreEntityTab>(params.tab === 'RESTAURANTS' ? 'RESTAURANTS' : 'DISHES');
  const [searchInput, setSearchInput] = useState(params.q || '');
  const [committedQuery, setCommittedQuery] = useState(params.q || '');
  const [maxPriceTzs, setMaxPriceTzs] = useState<number | undefined>(params.budget ? Number(params.budget) : undefined);
  const [maxDistanceKm, setMaxDistanceKm] = useState<number | undefined>(params.dist ? Number(params.dist) : undefined);
  const [openNowOnly, setOpenNowOnly] = useState(params.openNow === 'true');
  const [hasOfferOnly, setHasOfferOnly] = useState(false);
  const [verifiedKitchenOnly, setVerifiedKitchenOnly] = useState(params.verifiedKitchen === 'true');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | undefined>(params.category);

  useEffect(() => {
    if (params.service === 'PICKUP' || params.service === 'DELIVERY') setService(params.service);
    if (params.q !== undefined) { setSearchInput(params.q); setCommittedQuery(params.q); }
    if (params.budget !== undefined) setMaxPriceTzs(params.budget ? Number(params.budget) : undefined);
    if (params.dist !== undefined) setMaxDistanceKm(params.dist ? Number(params.dist) : undefined);
    if (params.openNow !== undefined) setOpenNowOnly(params.openNow === 'true');
    if (params.verifiedKitchen !== undefined) setVerifiedKitchenOnly(params.verifiedKitchen === 'true');
    if (params.tab === 'DISHES' || params.tab === 'RESTAURANTS') setActiveTab(params.tab);
    setSelectedCategoryId(params.category || undefined);
  }, [params.service, params.q, params.budget, params.dist, params.openNow, params.verifiedKitchen, params.tab, params.category]);

  const activeCategory = selectedCategoryId ? getCategoryById(selectedCategoryId) : undefined;
  const cuisineTypes = activeCategory && activeCategory.cuisineTypes.length > 0 ? activeCategory.cuisineTypes : undefined;
  const categoryKeywords = activeCategory ? [...activeCategory.searchKeywords] : undefined;

  const search = useExploreSearch({
    query: committedQuery,
    latitude: customerLocation.latitude,
    longitude: customerLocation.longitude,
    ward: params.ward || customerLocation.serviceAreaName || undefined,
    service,
    sort,
    maxPriceTzs,
    maxDistanceKm,
    openNow: openNowOnly || undefined,
    verifiedKitchen: verifiedKitchenOnly || undefined,
    cuisineTypes,
    categoryKeywords,
  });

  const hasActiveFilters = Boolean(
    committedQuery.trim() ||
      maxPriceTzs != null ||
      maxDistanceKm != null ||
      openNowOnly ||
      hasOfferOnly ||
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
    router.setParams({ q: undefined as any, budget: undefined as any, dist: undefined as any, openNow: undefined as any, verifiedKitchen: undefined as any, category: undefined as any });
  };

  const commitSearchTerm = (term: string) => {
    const trimmed = term.trim();
    setSearchInput(trimmed);
    setCommittedQuery(trimmed);
    AnalyticsService.trackEvent('SEARCH_STARTED', {
      query: trimmed,
      neighborhood: customerLocation.serviceAreaName || undefined,
    });
  };

  const currentLocationLabel = customerLocation.serviceAreaName
    ? `${customerLocation.serviceAreaName}, ${customerLocation.cityName || 'Dar es Salaam'}`
    : customerLocation.cityName || t('discoveryHeaderSelectArea');

  const showSynonymNotice =
    Boolean(committedQuery.trim()) &&
    (search.matchedVia === 'SYNONYM' || search.matchedVia === 'FUZZY') &&
    Boolean(search.matchedTerm) &&
    search.matchedTerm!.trim().toLowerCase() !== committedQuery.trim().toLowerCase() &&
    (search.dishes.length > 0 || search.restaurants.length > 0);

  const mapRestaurants = useMemo(
    () =>
      search.restaurants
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
    [search.restaurants]
  );

  const isTotalZero = !search.isLoading && search.dishes.length === 0 && search.restaurants.length === 0;
  const activeTabEmpty =
    !search.isLoading &&
    (activeTab === 'DISHES' ? search.dishes.length === 0 : search.restaurants.length === 0);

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
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.desktopContainer,
          { paddingBottom: useTabBarInset() + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ExploreControlsBar
          service={service}
          onChangeService={setService}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          dishesCount={search.dishes.length}
          restaurantsCount={search.restaurants.length}
          searchInput={searchInput}
          onChangeSearch={(txt) => {
            setSearchInput(txt);
            if (!txt.trim()) setCommittedQuery('');
          }}
          onSubmitSearch={() => commitSearchTerm(searchInput)}
          onSelectSuggestion={commitSearchTerm}
          sort={sort}
          onChangeSort={setSort}
          activeCategory={activeCategory}
          onClearCategory={() => {
            setSelectedCategoryId(undefined);
            router.setParams({ category: undefined as any });
          }}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly((v) => !v)}
          hasOfferOnly={hasOfferOnly}
          onToggleHasOffer={() => setHasOfferOnly((v) => !v)}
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

        {!committedQuery.trim() ? (
          <ExploreRecentAndPopular
            recentSearches={search.recentSearches}
            popularTerms={search.popularTerms}
            onSelectQuery={commitSearchTerm}
            onClearRecent={search.clearRecent}
          />
        ) : null}

        {showSynonymNotice ? (
          <View style={styles.synonymBanner}>
            <Ionicons name="sparkles-outline" size={16} color={colors.primary} />
            <Text style={styles.synonymText}>
              {t('discoveryShowingResultsFor')
                .replace('{matched}', search.matchedTerm!)
                .replace('{original}', committedQuery.trim())}
            </Text>
          </View>
        ) : null}

        {search.isLoading ? (
          <FeedCardSkeleton count={isTwoCol ? 4 : 3} twoColumn={isTwoCol} />
        ) : search.error ? (
          <ErrorState
            title={t('discoveryErrorTitle')}
            message={search.error}
            retryTitle={t('discoveryErrorRetry')}
            onRetry={search.reload}
          />
        ) : viewMode === 'map' ? (
          <View style={styles.mapWrap}>
            <GoogleMapView
              restaurants={mapRestaurants as any}
              height={520}
              onSelectRestaurant={(r: any) => router.push(`/restaurant/${r.id}` as any)}
            />
          </View>
        ) : isTotalZero || activeTabEmpty ? (
          <ExploreZeroResults
            query={committedQuery.trim()}
            service={service}
            isTwoCol={isTwoCol}
            closeMatches={search.closeMatches}
            hasActiveFilters={hasActiveFilters}
            onRequestCustomMeal={() =>
              router.push({
                pathname: '/(tabs)/custom',
                params: { dish: committedQuery.trim() },
              })
            }
            onClearFilters={handleClearFilters}
            onOpenRestaurant={(id) => router.push(`/restaurant/${id}` as any)}
          />
        ) : activeTab === 'DISHES' ? (
          <View>
            {search.primaryDishes.length > 0 ? (
              <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                {search.primaryDishes.map((dish, idx) => (
                  <View key={`${dish.branchId}-${dish.menuItemId}`} style={isTwoCol ? styles.twoColItem : undefined}>
                    <ExploreDishCard
                      dish={dish}
                      service={service}
                      onPress={() => router.push(`/restaurant/${dish.restaurantId}` as any)}
                      priority={idx < 2 ? 'high' : 'normal'}
                      isAboveFold={idx < 2}
                    />
                  </View>
                ))}
              </View>
            ) : null}

            {service === 'DELIVERY' && search.fartherDishes.length > 0 ? (
              <View style={styles.fartherSection}>
                <SectionHeader
                  title={t('discoveryFartherAwayTitle')}
                  subtitle={t('discoveryFartherAwaySub')}
                  style={styles.sectionHeader}
                />
                <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                  {search.fartherDishes.map((dish) => (
                    <View key={`${dish.branchId}-${dish.menuItemId}`} style={isTwoCol ? styles.twoColItem : undefined}>
                      <ExploreDishCard
                        dish={dish}
                        service="PICKUP"
                        onPress={() => router.push(`/restaurant/${dish.restaurantId}` as any)}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : (
          <View>
            {search.primaryRestaurants.length > 0 ? (
              <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                {search.primaryRestaurants.map((item, idx) => (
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

            {service === 'DELIVERY' && search.fartherRestaurants.length > 0 ? (
              <View style={styles.fartherSection}>
                <SectionHeader
                  title={t('discoveryFartherAwayTitle')}
                  subtitle={t('discoveryFartherAwaySub')}
                  style={styles.sectionHeader}
                />
                <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
                  {search.fartherRestaurants.map((item) => (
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
          </View>
        )}
      </ScrollView>

      <LocationModal visible={isLocationModalOpen} onClose={() => setIsLocationModalOpen(false)} />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    scrollContent: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.xxxl },
    desktopContainer: { maxWidth: DESKTOP_MAX_WIDTH, width: '100%', alignSelf: 'center', paddingHorizontal: Spacing.xl },
    synonymBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs + 2,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      marginBottom: Spacing.md,
    },
    synonymText: { ...Typography.bodyMedium, color: colors.textPrimary, flex: 1 },
    singleCol: { gap: Spacing.xs },
    twoColGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
    twoColItem: { width: '48.8%' },
    fartherSection: { marginTop: Spacing.lg },
    sectionHeader: { paddingHorizontal: 0, marginBottom: Spacing.sm },
    mapWrap: { height: 520, borderRadius: Radii.md, overflow: 'hidden' },
  });
