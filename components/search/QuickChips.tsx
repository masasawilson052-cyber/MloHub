import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui/Icon';
import { SearchScope, SearchState, SearchViewMode, countActiveFilters } from './searchState';

export interface QuickChipsProps {
  state: SearchState;
  onChangeState: (_updater: (_prev: SearchState) => SearchState) => void;
  onOpenFilters: () => void;
  showViewToggle?: boolean;
}

export const QuickChips: React.FC<QuickChipsProps> = ({
  state,
  onChangeState,
  onOpenFilters,
  showViewToggle = true,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const filterCount = countActiveFilters(state);

  const scopes: Array<{ key: SearchScope; label: string }> = [
    { key: 'ALL', label: t('searchScopeAll') },
    { key: 'DISHES', label: t('searchScopeDishes') },
    { key: 'RESTAURANTS', label: t('searchScopeRestaurants') },
  ];

  const renderChip = (
    key: string,
    label: string,
    active: boolean,
    onPress: () => void,
    iconName?: 'filter' | 'sparkles' | 'clock' | 'checkFilled'
  ) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        {
          backgroundColor: active ? colors.primary : colors.cardElevated,
          borderColor: active ? colors.primary : colors.border,
        },
      ]}
    >
      {iconName ? (
        <Icon name={iconName} size={14} color={active ? colors.textInverse : colors.textSecondary} />
      ) : null}
      <Text
        style={[
          styles.chipText,
          { color: active ? colors.textInverse : colors.textPrimary },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );

  const setView = (mode: SearchViewMode) => {
    onChangeState((prev) => ({ ...prev, viewMode: mode }));
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.scopeGroup}>
          {scopes.map((sc) =>
            renderChip(sc.key, sc.label, state.scope === sc.key, () =>
              onChangeState((prev) => ({ ...prev, scope: sc.key }))
            )
          )}
        </View>

        {showViewToggle ? (
          <View
            style={[
              styles.viewToggle,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
          >
            <TouchableOpacity
              onPress={() => setView('list')}
              style={[
                styles.viewBtn,
                state.viewMode === 'list' ? { backgroundColor: colors.cardElevated } : null,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: state.viewMode === 'list' }}
            >
              <Icon
                name="orders"
                size={14}
                color={state.viewMode === 'list' ? colors.primary : colors.textSecondary}
              />
              <Text
                style={[
                  styles.viewText,
                  { color: state.viewMode === 'list' ? colors.textPrimary : colors.textSecondary },
                ]}
              >
                {t('searchToggleList')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setView('map')}
              style={[
                styles.viewBtn,
                state.viewMode === 'map' ? { backgroundColor: colors.cardElevated } : null,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: state.viewMode === 'map' }}
            >
              <Icon
                name="pin"
                size={14}
                color={state.viewMode === 'map' ? colors.primary : colors.textSecondary}
              />
              <Text
                style={[
                  styles.viewText,
                  { color: state.viewMode === 'map' ? colors.textPrimary : colors.textSecondary },
                ]}
              >
                {t('searchToggleMap')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}
      >
        {renderChip(
          'filters',
          filterCount > 0 ? t('searchChipFiltersCount', { count: filterCount }) : t('searchChipFilters'),
          filterCount > 0,
          onOpenFilters,
          'filter'
        )}
        {renderChip('under6k', t('searchChipUnderPrice'), state.maxPriceTzs === 6000, () =>
          onChangeState((prev) => ({ ...prev, maxPriceTzs: prev.maxPriceTzs === 6000 ? null : 6000 }))
        )}
        {renderChip(
          'fast',
          t('searchChipFast'),
          state.maxEtaMin === 35,
          () => onChangeState((prev) => ({ ...prev, maxEtaMin: prev.maxEtaMin === 35 ? null : 35 })),
          'clock'
        )}
        {renderChip(
          'openNow',
          t('searchChipOpenNow'),
          state.openNow,
          () => onChangeState((prev) => ({ ...prev, openNow: !prev.openNow })),
          'checkFilled'
        )}
        {renderChip(
          'offers',
          t('searchChipOffers'),
          state.hasOffers,
          () => onChangeState((prev) => ({ ...prev, hasOffers: !prev.hasOffers })),
          'sparkles'
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  scopeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  viewToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.pill,
    borderWidth: 1,
    padding: 2,
  },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  viewText: {
    ...Typography.caption,
  },
  chipsScroll: {
    gap: Spacing.xs,
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  chipText: {
    ...Typography.caption,
  },
});
