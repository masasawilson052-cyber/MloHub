import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { DiscoveryRepository } from '../../repositories/discovery.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { PopularSearchTerm } from '../../types/exploreSearch';
import { Icon } from '../ui/Icon';
import { pickLocalized } from './groupMixedResults';
import {
  SearchState,
  clearAllSearchFilters,
  getActiveFilterChips,
} from './searchState';

export interface NoResultsProps {
  state: SearchState;
  service: DiscoveryServiceMode;
  latitude?: number | null;
  longitude?: number | null;
  popularTerms: PopularSearchTerm[];
  onChangeState: (_updater: (_prev: SearchState) => SearchState) => void;
  onSelectSuggestionTerm: (_term: string) => void;
  onOpenCustomMeal: (_query: string) => void;
}

export const NoResults: React.FC<NoResultsProps> = ({
  state,
  service,
  latitude,
  longitude,
  popularTerms,
  onChangeState,
  onSelectSuggestionTerm,
  onOpenCustomMeal,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const [unfilteredCount, setUnfilteredCount] = useState<number | null>(null);
  const activeChips = getActiveFilterChips(state, t);

  useEffect(() => {
    if (activeChips.length === 0) {
      setUnfilteredCount(null);
      return;
    }
    let active = true;
    DiscoveryRepository.searchExplore({
      query: state.query,
      latitude,
      longitude,
      service,
      sort: 'RECOMMENDED',
      entity: state.scope,
      limit: 1,
      offset: 0,
    })
      .then((res) => {
        if (!active) return;
        setUnfilteredCount(res.dishesTotalCount + res.restaurantsTotalCount);
      })
      .catch(() => {
        if (active) setUnfilteredCount(null);
      });

    return () => {
      active = false;
    };
  }, [state.query, state.scope, activeChips.length, service, latitude, longitude]);

  const trimmedQuery = state.query.trim();

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.cardElevated, borderColor: colors.border },
      ]}
    >
      <View style={[styles.iconCircle, { backgroundColor: colors.surfaceMuted }]}>
        <Icon name="search" size={24} color={colors.textMuted} />
      </View>

      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {trimmedQuery ? t('searchZeroTitle', { query: trimmedQuery }) : t('searchZeroTitlePlain')}
      </Text>

      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {activeChips.length > 0 && unfilteredCount != null && unfilteredCount > 0
          ? t('searchZeroWithFilters', { count: unfilteredCount })
          : t('searchZeroWithoutFilters')}
      </Text>

      {activeChips.length > 0 ? (
        <View style={styles.chipsWrap}>
          {activeChips.map((chip) => (
            <TouchableOpacity
              key={chip.key}
              onPress={() => onChangeState(chip.clear)}
              style={[
                styles.removeChip,
                { backgroundColor: colors.primarySoft, borderColor: colors.primary },
              ]}
              accessibilityRole="button"
            >
              <Text style={[styles.removeChipText, { color: colors.primary }]}>
                {t('searchZeroRemoveFilterPrefix', { label: chip.label })}
              </Text>
              <Icon name="close" size={14} color={colors.primary} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPress={() => onChangeState(clearAllSearchFilters)}
            style={[styles.clearAllBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
          >
            <Text style={[styles.clearAllText, { color: colors.textPrimary }]}>
              {t('searchZeroClearAllFilters')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {popularTerms.length > 0 ? (
        <View style={styles.suggestSection}>
          <Text style={[styles.suggestLabel, { color: colors.textSecondary }]}>
            {t('searchZeroYouMightLike')}
          </Text>
          <View style={styles.chipsWrap}>
            {popularTerms.slice(0, 5).map((item) => {
              const label = pickLocalized(language, item.termEn, item.termSw);
              return (
                <TouchableOpacity
                  key={`zero-${item.termEn}`}
                  onPress={() => onSelectSuggestionTerm(label)}
                  style={[
                    styles.suggestChip,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.suggestText, { color: colors.textPrimary }]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      {trimmedQuery ? (
        <TouchableOpacity
          onPress={() => onOpenCustomMeal(trimmedQuery)}
          style={[styles.customCta, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
        >
          <Icon name="sparkles" size={16} color={colors.textInverse} />
          <Text style={[styles.customCtaText, { color: colors.textInverse }]}>
            {t('searchZeroCustomCta', { query: trimmedQuery })}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...Typography.heading,
    textAlign: 'center',
  },
  subtitle: {
    ...Typography.body,
    textAlign: 'center',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  removeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  removeChipText: {
    ...Typography.caption,
  },
  clearAllBtn: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  clearAllText: {
    ...Typography.caption,
  },
  suggestSection: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  suggestLabel: {
    ...Typography.caption,
  },
  suggestChip: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  suggestText: {
    ...Typography.label,
  },
  customCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  customCtaText: {
    ...Typography.label,
  },
});
