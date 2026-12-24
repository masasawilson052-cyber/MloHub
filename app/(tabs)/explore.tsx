import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Header } from '../../components/Header';
import { LocationModal } from '../../components/LocationModal';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { BeforeTyping } from '../../components/search/BeforeTyping';
import { FiltersSheet } from '../../components/search/FiltersSheet';
import { MixedResults } from '../../components/search/MixedResults';
import { NoResults } from '../../components/search/NoResults';
import { QuickChips } from '../../components/search/QuickChips';
import {
  loadRecentSearches,
  pushRecentSearchItem,
  saveRecentSearches,
} from '../../components/search/recentSearchStorage';
import { SearchBar } from '../../components/search/SearchBar';
import { retryExploreTypoIfNeeded } from '../../components/search/groupMixedResults';
import { SearchMapView } from '../../components/search/SearchMapView';
import {
  SearchState,
  buildExploreSearchParams,
  countActiveFilters,
  parseSearchStateFromParams,
  serializeSearchStateToParams,
} from '../../components/search/searchState';
import { SuggestionList } from '../../components/search/SuggestionList';
import { useSuggestions } from '../../components/search/useSuggestions';
import { ErrorState, Skeleton } from '../../components/ui';
import { SavedFirstStatusBar } from '../../components/ui/SavedFirstStatusBar';
import { useSavedFirst } from '../../hooks/useSavedFirst';
import { CACHE_TTL_MS } from '../../services/offlineCacheLogic';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useFavouriteDishes } from '../../hooks/useFavouriteDishes';
import { DiscoveryRepository } from '../../repositories/discovery.repository';
import { AnalyticsService } from '../../services/AnalyticsService';
import { Spacing } from '../../theme/spacing';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import {
  ExploreDishItem,
  ExploreSearchResult,
  PopularSearchTerm,
  SearchSuggestionItem,
} from '../../types/exploreSearch';

const DESKTOP_MAX_WIDTH = 1200;

export default function ExploreScreen() {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const tabBarInset = useTabBarInset();
  const { openDishSheet } = useCartInteraction();

  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const service: DiscoveryServiceMode =
    String(params.service || 'DELIVERY').toUpperCase() === 'PICKUP' ? 'PICKUP' : 'DELIVERY';

  const {
    location: customerLocation,
    isLocationModalOpen,
    setIsLocationModalOpen,
    openLocationSelector,
  } = useCustomerLocation();
  const { favouriteDishIds, toggleFavouriteDish } = useFavouriteDishes();

  const [state, setState] = useState<SearchState>(() =>
    Platform.OS === 'web'
      ? parseSearchStateFromParams({}, service)
      : parseSearchStateFromParams(params, service)
  );
  const [inputText, setInputText] = useState(state.query);
  const [webParamsSynced, setWebParamsSynced] = useState(Platform.OS !== 'web');

  useEffect(() => {
    if (Platform.OS !== 'web' || webParamsSynced) return;
    const parsed = parseSearchStateFromParams(params, service);
    setState(parsed);
    setInputText(parsed.query);
    setWebParamsSynced(true);
  }, [params, service, webParamsSynced]);
  const [isTypingMode, setIsTypingMode] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<ExploreSearchResult | null>(null);

  const lat = customerLocation?.latitude ?? null;
  const lng = customerLocation?.longitude ?? null;
  const ward = customerLocation?.serviceAreaName ?? null;
  const locationLabel =
    customerLocation?.serviceAreaName || customerLocation?.cityName || t('selectArea');

  const popularQuery = useSavedFirst<PopularSearchTerm[]>(
    `popular_terms_${lat != null ? lat.toFixed(2) : 'any'}_${lng != null ? lng.toFixed(2) : 'any'}`,
    () => DiscoveryRepository.getPopularSearchTerms(lat, lng, 8),
    { ttlMs: CACHE_TTL_MS.DEFAULT }
  );
  const popularTerms = popularQuery.data ?? [];

  useEffect(() => {
    void loadRecentSearches().then(setRecentSearches);
  }, []);

  const persistRecents = useCallback((next: string[]) => {
    setRecentSearches(next);
    void saveRecentSearches(next);
  }, []);

  const addRecentSearch = useCallback(
    (term: string) => {
      persistRecents(pushRecentSearchItem(recentSearches, term));
    },
    [recentSearches, persistRecents]
  );

  const hasSubmittedSearch =
    Boolean(state.query.trim()) || countActiveFilters(state) > 0 || state.scope !== 'ALL';

  const { suggestions, loading: suggestionsLoading, showFooterTip } = useSuggestions({
    query: inputText,
    latitude: lat,
    longitude: lng,
    service,
    enabled: isTypingMode && inputText.trim().length >= 2,
  });

  const runSearch = useCallback(
    async (nextState: SearchState, skipTypoFallback = false) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const searchParams = buildExploreSearchParams(nextState, { lat, lng, ward, service });
        const rawRes = await DiscoveryRepository.searchExplore(searchParams);
        const res = skipTypoFallback
          ? rawRes
          : await retryExploreTypoIfNeeded(rawRes, searchParams, { lat, lng, service });
        setResults(res);
        AnalyticsService.trackEvent('SEARCH_COMPLETED', {
          query: nextState.query.trim(),
          resultCount: res.dishes.length + res.restaurants.length,
          metadata: { scope: nextState.scope },
        });
      } catch (err: any) {
        setErrorMsg(err?.message || t('discoveryLoadError'));
      } finally {
        setLoading(false);
      }
    },
    [lat, lng, ward, service, t]
  );

  useEffect(() => {
    if (!hasSubmittedSearch) {
      setResults(null);
      return;
    }
    void runSearch(state);
    const serialized = serializeSearchStateToParams(state);
    router.setParams(serialized);
  }, [state, hasSubmittedSearch, runSearch, router]);

  const commitQuery = useCallback(
    (term: string) => {
      const trimmed = term.trim();
      setInputText(trimmed);
      setIsTypingMode(false);
      if (trimmed) addRecentSearch(trimmed);
      setState((prev) => ({ ...prev, query: trimmed }));
    },
    [addRecentSearch]
  );

  const handleSelectSuggestion = (item: SearchSuggestionItem) => {
    const label = language === 'sw' && item.labelSw ? item.labelSw : item.labelEn;
    if (item.suggestionType === 'RESTAURANT' && item.restaurantId) {
      addRecentSearch(label);
      setIsTypingMode(false);
      router.push({ pathname: '/restaurant/[id]', params: { id: item.restaurantId } });
      return;
    }
    commitQuery(label);
  };

  const handlePressRestaurant = (rest: DiscoveryFeedItem) => {
    router.push({ pathname: '/restaurant/[id]', params: { id: rest.restaurantId } });
  };

  const handlePressDish = (dish: ExploreDishItem) => {
    void openDishSheet({
      dishId: dish.menuItemId,
      dishName: dish.nameEn,
      dishNameSwahili: dish.nameSw,
      description: dish.descriptionEn || undefined,
      restaurantId: dish.restaurantId,
      restaurantName: dish.restaurantName,
      branchId: dish.branchId,
      priceTzs: dish.priceTzs,
      imageUrl: (dish.photoCardUrl || dish.imageUrl) || undefined,
    });
  };

  const filteredDishes = useMemo(() => {
    if (!results) return [];
    return state.hasOffers ? results.dishes.filter((d) => d.hasOffers) : results.dishes;
  }, [results, state.hasOffers]);

  const isZeroResults =
    hasSubmittedSearch &&
    !loading &&
    !errorMsg &&
    results != null &&
    filteredDishes.length === 0 &&
    results.restaurants.length === 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <Header
        location={locationLabel}
        onOpenLocation={openLocationSelector}
        onOpenProfile={() => router.push('/(tabs)/profile')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: tabBarInset + Spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.inner, isDesktop ? styles.innerDesktop : null]}>
          <SearchBar
            value={inputText}
            onChangeText={(txt) => {
              setInputText(txt);
              setIsTypingMode(true);
            }}
            onFocus={() => setIsTypingMode(true)}
            onSubmit={() => commitQuery(inputText)}
            onClear={() => {
              setInputText('');
              setState((prev) => ({ ...prev, query: '' }));
            }}
            showCancel={isTypingMode}
            onCancel={() => setIsTypingMode(false)}
          />

          {isTypingMode && inputText.trim().length >= 2 ? (
            <SuggestionList
              query={inputText}
              suggestions={suggestions}
              loading={suggestionsLoading}
              showFooterTip={showFooterTip}
              onSelectSuggestion={handleSelectSuggestion}
              onFillSuggestion={(txt) => setInputText(txt)}
            />
          ) : !hasSubmittedSearch ? (
            <>
              <SavedFirstStatusBar
                isRefreshing={popularQuery.isRefreshing && popularTerms.length > 0}
                savedAt={popularQuery.savedAt}
              />
              <BeforeTyping
              recentSearches={recentSearches}
              popularTerms={popularTerms}
              onSelectTerm={commitQuery}
              onRemoveRecent={(term) =>
                persistRecents(recentSearches.filter((item) => item !== term))
              }
              onClearRecents={() => persistRecents([])}
              onSelectCategory={(cat) => {
                setIsTypingMode(false);
                setState((prev) => ({ ...prev, category: cat.id }));
              }}
            />
            </>
          ) : (
            <View style={styles.resultsLayout}>
              {isDesktop ? (
                <View style={styles.desktopSidebar}>
                  <FiltersSheet
                    visible={false}
                    onClose={() => {}}
                    state={state}
                    service={service}
                    latitude={lat}
                    longitude={lng}
                    ward={ward}
                    onApply={(next) => setState(next)}
                    inline
                  />
                </View>
              ) : null}

              <View style={styles.mainCol}>
                <QuickChips
                  state={state}
                  onChangeState={setState}
                  onOpenFilters={() => setFiltersOpen(true)}
                />

                {loading ? (
                  <View style={styles.loadingBox}>
                    <Skeleton height={88} borderRadius={12} />
                    <Skeleton height={88} borderRadius={12} />
                    <Skeleton height={88} borderRadius={12} />
                  </View>
                ) : errorMsg ? (
                  <ErrorState message={errorMsg} onRetry={() => void runSearch(state)} />
                ) : isZeroResults ? (
                  <NoResults
                    state={state}
                    service={service}
                    latitude={lat}
                    longitude={lng}
                    popularTerms={popularTerms}
                    onChangeState={setState}
                    onSelectSuggestionTerm={commitQuery}
                    onOpenCustomMeal={(q) =>
                      router.push({ pathname: '/(tabs)/custom', params: { dish: q } })
                    }
                  />
                ) : results ? (
                  state.viewMode === 'map' ? (
                    <SearchMapView
                      restaurants={results.restaurants}
                      onPressRestaurant={handlePressRestaurant}
                      isDesktop={isDesktop}
                    />
                  ) : (
                    <MixedResults
                      query={state.query}
                      scope={state.scope}
                      dishes={filteredDishes}
                      restaurants={results.restaurants}
                      dishesTotalCount={results.dishesTotalCount}
                      restaurantsTotalCount={results.restaurantsTotalCount}
                      matchedTerm={results.matchedTerm}
                      matchedVia={results.matchedVia}
                      favouriteDishIds={favouriteDishIds}
                      onToggleFavourite={(id) => void toggleFavouriteDish(id)}
                      onPressDish={handlePressDish}
                      onPressRestaurant={handlePressRestaurant}
                      onSelectTerm={commitQuery}
                      onSearchOriginal={(orig) => { void runSearch({ ...state, query: orig }, true); }}
                      isDesktop={isDesktop}
                    />
                  )
                ) : null}
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      {!isDesktop ? (
        <FiltersSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          state={state}
          service={service}
          latitude={lat}
          longitude={lng}
          ward={ward}
          onApply={(next) => setState(next)}
        />
      ) : null}

      <LocationModal
        visible={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  inner: { width: '100%', gap: Spacing.md },
  innerDesktop: { maxWidth: DESKTOP_MAX_WIDTH, alignSelf: 'center' },
  resultsLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.lg },
  desktopSidebar: { width: 280 },
  mainCol: { flex: 1, gap: Spacing.md },
  loadingBox: { gap: Spacing.sm, paddingVertical: Spacing.sm },
});
