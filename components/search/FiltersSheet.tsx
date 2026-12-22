import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { DiscoveryRepository } from '../../repositories/discovery.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { BottomSheet } from '../ui/BottomSheet';
import {
  ALLOWED_SEARCH_SORTS,
  SearchSortOption,
  SearchState,
  clearAllSearchFilters,
} from './searchState';

export interface FiltersSheetProps {
  visible: boolean;
  onClose: () => void;
  state: SearchState;
  service: DiscoveryServiceMode;
  latitude?: number | null;
  longitude?: number | null;
  ward?: string | null;
  onApply: (_next: SearchState) => void;
  inline?: boolean;
}

export const FiltersSheet: React.FC<FiltersSheetProps> = ({
  visible,
  onClose,
  state,
  service,
  latitude,
  longitude,
  ward,
  onApply,
  inline = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [draft, setDraft] = useState<SearchState>(state);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);

  useEffect(() => {
    if (visible || inline) {
      setDraft(state);
    }
  }, [visible, inline, state]);

  useEffect(() => {
    if (!visible && !inline) return;
    let active = true;
    setCounting(true);
    const timer = setTimeout(() => {
      DiscoveryRepository.searchExplore({
        query: draft.query,
        latitude,
        longitude,
        ward,
        service,
        sort: draft.sort,
        maxPriceTzs: draft.maxPriceTzs ?? undefined,
        maxEtaMin: draft.maxEtaMin ?? undefined,
        minRating: draft.minRating ?? undefined,
        openNow: draft.openNow || undefined,
        dietaryTags: draft.vegetarian ? ['vegetarian'] : undefined,
        entity: draft.scope,
        limit: 1,
        offset: 0,
      })
        .then((res) => {
          if (!active) return;
          const total =
            draft.scope === 'DISHES'
              ? res.dishesTotalCount
              : draft.scope === 'RESTAURANTS'
                ? res.restaurantsTotalCount
                : res.dishesTotalCount + res.restaurantsTotalCount;
          setLiveCount(total);
        })
        .catch(() => {
          if (active) setLiveCount(null);
        })
        .finally(() => {
          if (active) setCounting(false);
        });
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible, inline, draft, service, latitude, longitude, ward]);

  const sortLabels: Record<SearchSortOption, string> = {
    RECOMMENDED: t('searchSortRecommended'),
    FASTEST: t('searchSortFastest'),
    CHEAPEST: t('searchSortCheapest'),
    TOP_RATED: t('searchSortTopRated'),
    NEAREST: t('searchSortNearest'),
  };

  const renderPill = (label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.pill,
        {
          backgroundColor: selected ? colors.primary : colors.surfaceMuted,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
    >
      <Text style={[styles.pillText, { color: selected ? colors.textInverse : colors.textPrimary }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  const body = (
    <View style={styles.body}>
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchFilterSortTitle')}
        </Text>
        <View style={styles.pillsRow}>
          {ALLOWED_SEARCH_SORTS.map((opt) =>
            renderPill(sortLabels[opt], draft.sort === opt, () =>
              setDraft((prev) => ({ ...prev, sort: opt }))
            )
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchFilterPriceTitle')}
        </Text>
        <View style={styles.pillsRow}>
          {renderPill(t('searchFilterPriceAny'), draft.maxPriceTzs == null, () =>
            setDraft((prev) => ({ ...prev, maxPriceTzs: null }))
          )}
          {renderPill(t('searchFilterPrice6k'), draft.maxPriceTzs === 6000, () =>
            setDraft((prev) => ({ ...prev, maxPriceTzs: 6000 }))
          )}
          {renderPill(t('searchFilterPrice10k'), draft.maxPriceTzs === 10000, () =>
            setDraft((prev) => ({ ...prev, maxPriceTzs: 10000 }))
          )}
          {renderPill(t('searchFilterPrice15k'), draft.maxPriceTzs === 15000, () =>
            setDraft((prev) => ({ ...prev, maxPriceTzs: 15000 }))
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchFilterEtaTitle')}
        </Text>
        <View style={styles.pillsRow}>
          {renderPill(t('searchFilterEtaAny'), draft.maxEtaMin == null, () =>
            setDraft((prev) => ({ ...prev, maxEtaMin: null }))
          )}
          {renderPill(t('searchFilterEta30'), draft.maxEtaMin === 30, () =>
            setDraft((prev) => ({ ...prev, maxEtaMin: 30 }))
          )}
          {renderPill(t('searchFilterEta45'), draft.maxEtaMin === 45, () =>
            setDraft((prev) => ({ ...prev, maxEtaMin: 45 }))
          )}
          {renderPill(t('searchFilterEta60'), draft.maxEtaMin === 60, () =>
            setDraft((prev) => ({ ...prev, maxEtaMin: 60 }))
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchFilterRatingTitle')}
        </Text>
        <View style={styles.pillsRow}>
          {renderPill(t('searchFilterRatingAny'), draft.minRating == null, () =>
            setDraft((prev) => ({ ...prev, minRating: null }))
          )}
          {renderPill(t('searchFilterRating4'), draft.minRating === 4, () =>
            setDraft((prev) => ({ ...prev, minRating: 4 }))
          )}
          {renderPill(t('searchFilterRating45'), draft.minRating === 4.5, () =>
            setDraft((prev) => ({ ...prev, minRating: 4.5 }))
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchFilterMoreTitle')}
        </Text>
        <View style={styles.pillsRow}>
          {renderPill(t('searchFilterOpenNow'), draft.openNow, () =>
            setDraft((prev) => ({ ...prev, openNow: !prev.openNow }))
          )}
          {renderPill(t('searchFilterOffers'), draft.hasOffers, () =>
            setDraft((prev) => ({ ...prev, hasOffers: !prev.hasOffers }))
          )}
          {renderPill(t('searchFilterVegetarian'), draft.vegetarian, () =>
            setDraft((prev) => ({ ...prev, vegetarian: !prev.vegetarian }))
          )}
        </View>
      </View>
    </View>
  );

  const footer = (
    <View style={styles.footerRow}>
      <TouchableOpacity
        onPress={() => setDraft((prev) => clearAllSearchFilters(prev))}
        style={[styles.resetBtn, { borderColor: colors.border }]}
        accessibilityRole="button"
      >
        <Text style={[styles.resetText, { color: colors.textPrimary }]}>
          {t('searchFiltersReset')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => {
          onApply(draft);
          if (!inline) onClose();
        }}
        style={[styles.applyBtn, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
      >
        <Text style={[styles.applyText, { color: colors.textInverse }]}>
          {counting
            ? t('searchFiltersLoadingCount')
            : liveCount != null
              ? t('searchFiltersApplyCount', { count: liveCount })
              : t('searchFiltersApplyPlain')}
        </Text>
      </TouchableOpacity>
    </View>
  );

  if (inline) {
    return (
      <View
        style={[
          styles.inlinePanel,
          { backgroundColor: colors.cardElevated, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.inlineHeader, { color: colors.textPrimary }]}>
          {t('searchFiltersTitle')}
        </Text>
        {body}
        {footer}
      </View>
    );
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('searchFiltersTitle')} footer={footer}>
      {body}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: {
    gap: Spacing.md,
  },
  section: {
    gap: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.label,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  pill: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  pillText: {
    ...Typography.caption,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  resetBtn: {
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  resetText: {
    ...Typography.label,
  },
  applyBtn: {
    flex: 1,
    borderRadius: Radii.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  applyText: {
    ...Typography.label,
  },
  inlinePanel: {
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  inlineHeader: {
    ...Typography.heading,
  },
});
