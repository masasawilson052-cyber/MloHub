import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HeroSearchBar } from './HeroSearchBar';
import { SegmentedControl, Chip } from '../ui';
import { DiscoveryFeedSort, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { FoodCategory } from '../../config/foodCategories';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';

export interface ExploreControlsBarProps {
  service: DiscoveryServiceMode;
  onChangeService: (next: DiscoveryServiceMode) => void;
  viewMode: 'list' | 'map';
  onChangeViewMode: (next: 'list' | 'map') => void;
  searchInput: string;
  onChangeSearch: (next: string) => void;
  onSubmitSearch: () => void;
  onSelectSuggestion: (text: string) => void;
  sort: DiscoveryFeedSort;
  onChangeSort: (next: DiscoveryFeedSort) => void;
  activeCategory?: FoodCategory;
  onClearCategory: () => void;
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  verifiedKitchenOnly: boolean;
  onToggleVerifiedKitchen: () => void;
  maxPriceTzs?: number;
  onToggleUnder10k: () => void;
  maxDistanceKm?: number;
  onToggleDistance: (km: number) => void;
  hasActiveFilters: boolean;
  onClearAll: () => void;
  latitude?: number;
  longitude?: number;
}

export const ExploreControlsBar: React.FC<ExploreControlsBarProps> = ({
  service,
  onChangeService,
  viewMode,
  onChangeViewMode,
  searchInput,
  onChangeSearch,
  onSubmitSearch,
  onSelectSuggestion,
  sort,
  onChangeSort,
  activeCategory,
  onClearCategory,
  openNowOnly,
  onToggleOpenNow,
  verifiedKitchenOnly,
  onToggleVerifiedKitchen,
  maxPriceTzs,
  onToggleUnder10k,
  maxDistanceKm,
  onToggleDistance,
  hasActiveFilters,
  onClearAll,
  latitude,
  longitude,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const serviceOptions = useMemo(
    () => [
      { value: 'DELIVERY' as const, label: t('discoveryServiceDelivery') },
      { value: 'PICKUP' as const, label: t('discoveryServicePickup') },
    ],
    [t]
  );

  const viewOptions = useMemo(
    () => [
      { value: 'list' as const, label: t('discoveryViewList') },
      { value: 'map' as const, label: t('discoveryViewMap') },
    ],
    [t]
  );

  const sortOptions: { id: DiscoveryFeedSort; label: string; icon: keyof typeof Ionicons.glyphMap }[] =
    useMemo(
      () => [
        { id: 'RECOMMENDED', label: t('discoverySortRecommended'), icon: 'sparkles-outline' },
        { id: 'NEAREST', label: t('discoverySortNearest'), icon: 'navigate-outline' },
        { id: 'FASTEST', label: t('discoverySortFastest'), icon: 'flash-outline' },
        { id: 'CHEAPEST', label: t('discoverySortCheapest'), icon: 'pricetag-outline' },
        { id: 'TOP_RATED', label: t('discoverySortTopRated'), icon: 'star-outline' },
      ],
      [t]
    );

  return (
    <View style={styles.controlsBlock}>
      <View style={styles.topSwitchRow}>
        <SegmentedControl
          options={serviceOptions}
          selectedValue={service}
          onValueChange={onChangeService}
          style={styles.serviceFlex}
        />
        <SegmentedControl
          options={viewOptions}
          selectedValue={viewMode}
          onValueChange={onChangeViewMode}
          style={styles.viewToggle}
        />
      </View>

      <View style={styles.searchWrap}>
        <HeroSearchBar
          value={searchInput}
          onChangeText={onChangeSearch}
          onSubmit={onSubmitSearch}
          latitude={latitude}
          longitude={longitude}
          placeholder={t('discoverySearchPlaceholder')}
          onSelectSuggestion={(sug) => onSelectSuggestion(sug.text)}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {sortOptions.map((opt) => {
          const selected = sort === opt.id;
          return (
            <Chip
              key={opt.id}
              label={opt.label}
              selected={selected}
              icon={
                <Ionicons
                  name={opt.icon}
                  size={14}
                  color={selected ? colors.card : colors.textSecondary}
                />
              }
              onPress={() => onChangeSort(opt.id)}
            />
          );
        })}
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {activeCategory ? (
          <Chip
            label={language === 'sw' ? activeCategory.labelSw : activeCategory.labelEn}
            selected
            icon={<Ionicons name="close-circle" size={14} color={colors.card} />}
            onPress={onClearCategory}
          />
        ) : null}

        <Chip label={t('discoveryFilterOpenNow')} selected={openNowOnly} onPress={onToggleOpenNow} />
        <Chip
          label={t('discoveryFilterVerifiedKitchen')}
          selected={verifiedKitchenOnly}
          onPress={onToggleVerifiedKitchen}
        />
        <Chip
          label={t('discoveryFilterUnder10k')}
          selected={maxPriceTzs === 10000}
          onPress={onToggleUnder10k}
        />
        <Chip
          label={t('discoveryFilterWithin3km')}
          selected={maxDistanceKm === 3}
          onPress={() => onToggleDistance(3)}
        />
        <Chip
          label={t('discoveryFilterWithin5km')}
          selected={maxDistanceKm === 5}
          onPress={() => onToggleDistance(5)}
        />
        {hasActiveFilters ? (
          <Chip
            label={t('discoveryFilterClearAll')}
            icon={<Ionicons name="refresh-outline" size={14} color={colors.textSecondary} />}
            onPress={onClearAll}
          />
        ) : null}
      </ScrollView>
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    controlsBlock: {
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    topSwitchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    serviceFlex: {
      flex: 1,
    },
    viewToggle: {
      width: 148,
    },
    searchWrap: {
      zIndex: 20,
    },
    chipsRow: {
      flexDirection: 'row',
      gap: Spacing.xs + 2,
      paddingVertical: Spacing.xxs,
    },
  });
