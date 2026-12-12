import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Chip } from '../ui';
import { DiscoveryFeedSort } from '../../types/discoveryFeed';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';

export interface HomeStickyFilterBarProps {
  sort: DiscoveryFeedSort;
  onChangeSort: (next: DiscoveryFeedSort) => void;
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  under10kOnly: boolean;
  onToggleUnder10k: () => void;
  under3kmOnly: boolean;
  onToggleUnder3km: () => void;
  verifiedKitchenOnly: boolean;
  onToggleVerifiedKitchen: () => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

export const HomeStickyFilterBar: React.FC<HomeStickyFilterBarProps> = ({
  sort,
  onChangeSort,
  openNowOnly,
  onToggleOpenNow,
  under10kOnly,
  onToggleUnder10k,
  under3kmOnly,
  onToggleUnder3km,
  verifiedKitchenOnly,
  onToggleVerifiedKitchen,
  hasActiveFilters,
  onClearFilters,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const sortOptions: { value: DiscoveryFeedSort; label: string }[] = useMemo(
    () => [
      { value: 'RECOMMENDED', label: t('discoverySortRecommended') },
      { value: 'NEAREST', label: t('discoverySortNearest') },
      { value: 'FASTEST', label: t('discoverySortFastest') },
      { value: 'CHEAPEST', label: t('discoverySortCheapest') },
      { value: 'TOP_RATED', label: t('discoverySortTopRated') },
    ],
    [t]
  );

  return (
    <View style={styles.stickyWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {sortOptions.map((opt) => (
          <Chip
            key={opt.value}
            label={opt.label}
            selected={sort === opt.value}
            onPress={() => onChangeSort(opt.value)}
          />
        ))}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        <Chip
          label={t('discoveryFilterOpenNow')}
          selected={openNowOnly}
          icon={
            <Ionicons
              name="time-outline"
              size={14}
              color={openNowOnly ? colors.onPrimary : colors.textPrimary}
            />
          }
          onPress={onToggleOpenNow}
        />
        <Chip
          label={t('discoveryFilterUnder10k')}
          selected={under10kOnly}
          icon={
            <Ionicons
              name="pricetag-outline"
              size={14}
              color={under10kOnly ? colors.onPrimary : colors.primary}
            />
          }
          onPress={onToggleUnder10k}
        />
        <Chip
          label={t('discoveryFilterWithin3km')}
          selected={under3kmOnly}
          icon={
            <Ionicons
              name="navigate-outline"
              size={14}
              color={under3kmOnly ? colors.onPrimary : colors.textPrimary}
            />
          }
          onPress={onToggleUnder3km}
        />
        <Chip
          label={t('discoveryFilterVerifiedKitchen')}
          selected={verifiedKitchenOnly}
          icon={
            <Ionicons
              name="shield-checkmark-outline"
              size={14}
              color={verifiedKitchenOnly ? colors.onPrimary : colors.success}
            />
          }
          onPress={onToggleVerifiedKitchen}
        />
        {hasActiveFilters ? (
          <Chip
            label={t('discoveryFilterClearAll')}
            icon={<Ionicons name="close-circle-outline" size={14} color={colors.error} />}
            onPress={onClearFilters}
          />
        ) : null}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stickyWrap: {
      backgroundColor: colors.background,
      paddingTop: Spacing.xs,
      paddingBottom: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: Spacing.xs + 2,
      marginBottom: Spacing.sm,
      zIndex: 15,
    },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs + 2,
      paddingRight: Spacing.sm,
    },
  });
