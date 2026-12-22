import { getCategoryById } from '../../config/foodCategories';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ExploreSearchParams } from '../../types/exploreSearch';
import { formatTzs } from '../../utils/formatters';

export type SearchSortOption = 'RECOMMENDED' | 'FASTEST' | 'CHEAPEST' | 'TOP_RATED' | 'NEAREST';
export type SearchScope = 'ALL' | 'DISHES' | 'RESTAURANTS';
export type SearchViewMode = 'list' | 'map';

export const ALLOWED_SEARCH_SORTS: readonly SearchSortOption[] = [
  'RECOMMENDED',
  'FASTEST',
  'CHEAPEST',
  'TOP_RATED',
  'NEAREST',
] as const;

export interface SearchState {
  query: string;
  scope: SearchScope;
  sort: SearchSortOption;
  maxPriceTzs: number | null;
  maxEtaMin: number | null;
  minRating: number | null;
  openNow: boolean;
  hasOffers: boolean;
  vegetarian: boolean;
  category: string | null;
  viewMode: SearchViewMode;
}

export const DEFAULT_SEARCH_STATE: SearchState = {
  query: '',
  scope: 'ALL',
  sort: 'RECOMMENDED',
  maxPriceTzs: null,
  maxEtaMin: null,
  minRating: null,
  openNow: false,
  hasOffers: false,
  vegetarian: false,
  category: null,
  viewMode: 'list',
};

export function getDefaultViewMode(service: DiscoveryServiceMode): SearchViewMode {
  return service === 'PICKUP' ? 'map' : 'list';
}

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

export function parseSearchStateFromParams(
  params: Record<string, string | string[] | undefined>,
  service: DiscoveryServiceMode
): SearchState {
  const q = firstParam(params.q) ?? firstParam(params.query) ?? '';
  const rawScope = (firstParam(params.scope) || 'ALL').toUpperCase();
  const scope: SearchScope =
    rawScope === 'DISHES' || rawScope === 'RESTAURANTS' ? rawScope : 'ALL';

  const rawSort = (firstParam(params.sort) || 'RECOMMENDED').toUpperCase();
  const sort: SearchSortOption = ALLOWED_SEARCH_SORTS.includes(rawSort as SearchSortOption)
    ? (rawSort as SearchSortOption)
    : 'RECOMMENDED';

  const rawPrice = firstParam(params.maxPrice);
  const maxPriceTzs = rawPrice && Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0
    ? Number(rawPrice)
    : null;

  const rawEta = firstParam(params.maxEta);
  const maxEtaMin = rawEta && Number.isFinite(Number(rawEta)) && Number(rawEta) > 0
    ? Number(rawEta)
    : null;

  const rawRating = firstParam(params.minRating);
  const minRating = rawRating && Number.isFinite(Number(rawRating)) && Number(rawRating) > 0
    ? Number(rawRating)
    : null;

  const openNow = firstParam(params.openNow) === '1' || firstParam(params.openNow) === 'true';
  const hasOffers = firstParam(params.offers) === '1' || firstParam(params.offers) === 'true';
  const vegetarian = firstParam(params.veg) === '1' || firstParam(params.veg) === 'true';
  const category = firstParam(params.category)?.trim() || null;

  const rawView = firstParam(params.view);
  const viewMode: SearchViewMode =
    rawView === 'map' || rawView === 'list' ? rawView : getDefaultViewMode(service);

  return {
    query: q,
    scope,
    sort,
    maxPriceTzs,
    maxEtaMin,
    minRating,
    openNow,
    hasOffers,
    vegetarian,
    category,
    viewMode,
  };
}

export function serializeSearchStateToParams(state: SearchState): Record<string, string> {
  const out: Record<string, string> = {};
  if (state.query.trim()) out.q = state.query.trim();
  if (state.scope !== 'ALL') out.scope = state.scope;
  if (state.sort !== 'RECOMMENDED') out.sort = state.sort;
  if (state.maxPriceTzs != null) out.maxPrice = String(state.maxPriceTzs);
  if (state.maxEtaMin != null) out.maxEta = String(state.maxEtaMin);
  if (state.minRating != null) out.minRating = String(state.minRating);
  if (state.openNow) out.openNow = '1';
  if (state.hasOffers) out.offers = '1';
  if (state.vegetarian) out.veg = '1';
  if (state.category) out.category = state.category;
  if (state.viewMode !== 'list') out.view = state.viewMode;
  return out;
}

export function countActiveFilters(state: SearchState): number {
  let count = 0;
  if (state.sort !== 'RECOMMENDED') count += 1;
  if (state.maxPriceTzs != null) count += 1;
  if (state.maxEtaMin != null) count += 1;
  if (state.minRating != null) count += 1;
  if (state.openNow) count += 1;
  if (state.hasOffers) count += 1;
  if (state.vegetarian) count += 1;
  if (state.category) count += 1;
  return count;
}

export function clearAllSearchFilters(state: SearchState): SearchState {
  return {
    ...state,
    sort: 'RECOMMENDED',
    maxPriceTzs: null,
    maxEtaMin: null,
    minRating: null,
    openNow: false,
    hasOffers: false,
    vegetarian: false,
    category: null,
  };
}

export interface RemovableFilterChip {
  key: string;
  label: string;
  clear: (_s: SearchState) => SearchState;
}

export function getActiveFilterChips(
  state: SearchState,
  t: (_key: string, _vars?: Record<string, string | number>) => string
): RemovableFilterChip[] {
  const chips: RemovableFilterChip[] = [];
  if (state.maxPriceTzs != null) {
    chips.push({
      key: 'maxPrice',
      label: `≤ ${formatTzs(state.maxPriceTzs)}`,
      clear: (s) => ({ ...s, maxPriceTzs: null }),
    });
  }
  if (state.maxEtaMin != null) {
    chips.push({
      key: 'maxEta',
      label: `≤ ${state.maxEtaMin} min`,
      clear: (s) => ({ ...s, maxEtaMin: null }),
    });
  }
  if (state.minRating != null) {
    chips.push({
      key: 'minRating',
      label: `${state.minRating.toFixed(1)}+`,
      clear: (s) => ({ ...s, minRating: null }),
    });
  }
  if (state.openNow) {
    chips.push({
      key: 'openNow',
      label: t('searchFilterOpenNow'),
      clear: (s) => ({ ...s, openNow: false }),
    });
  }
  if (state.hasOffers) {
    chips.push({
      key: 'hasOffers',
      label: t('searchFilterOffers'),
      clear: (s) => ({ ...s, hasOffers: false }),
    });
  }
  if (state.vegetarian) {
    chips.push({
      key: 'vegetarian',
      label: t('searchFilterVegetarian'),
      clear: (s) => ({ ...s, vegetarian: false }),
    });
  }
  if (state.category) {
    chips.push({
      key: 'category',
      label: state.category,
      clear: (s) => ({ ...s, category: null }),
    });
  }
  if (state.sort !== 'RECOMMENDED') {
    chips.push({
      key: 'sort',
      label: state.sort,
      clear: (s) => ({ ...s, sort: 'RECOMMENDED' }),
    });
  }
  return chips;
}

export function buildExploreSearchParams(
  state: SearchState,
  loc: { lat: number | null; lng: number | null; ward: string | null; service: DiscoveryServiceMode }
): ExploreSearchParams {
  const activeCat = state.category ? getCategoryById(state.category) : undefined;
  return {
    query: state.query,
    latitude: loc.lat,
    longitude: loc.lng,
    ward: loc.ward,
    service: loc.service,
    sort: state.sort,
    maxPriceTzs: state.maxPriceTzs ?? undefined,
    maxEtaMin: state.maxEtaMin ?? undefined,
    minRating: state.minRating ?? undefined,
    openNow: state.openNow || undefined,
    hasOffers: state.hasOffers || undefined,
    dietaryTags: state.vegetarian ? ['vegetarian'] : undefined,
    cuisineTypes: activeCat?.cuisineTypes,
    categoryKeywords: activeCat?.searchKeywords,
    entity: state.scope,
    limit: 30,
    offset: 0,
  };
}
