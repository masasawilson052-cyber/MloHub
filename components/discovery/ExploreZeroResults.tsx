import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { ExploreDishCard } from './ExploreDishCard';
import { EmptyState, Button, SectionHeader } from '../ui';
import { ExploreDishItem } from '../../types/exploreSearch';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';

export interface ExploreZeroResultsProps {
  query: string;
  service: DiscoveryServiceMode;
  isTwoCol: boolean;
  closeMatches: ExploreDishItem[];
  hasActiveFilters: boolean;
  onRequestCustomMeal: () => void;
  onClearFilters: () => void;
  onOpenRestaurant: (restaurantId: string) => void;
}

export const ExploreZeroResults: React.FC<ExploreZeroResultsProps> = ({
  query,
  service,
  isTwoCol,
  closeMatches,
  hasActiveFilters,
  onRequestCustomMeal,
  onClearFilters,
  onOpenRestaurant,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const title = query
    ? t('discoveryZeroResultsTitle').replace('{query}', query)
    : t('discoveryEmptyTitle');
  const message = query ? t('discoveryZeroResultsSub') : t('discoveryEmptySubtitle');

  return (
    <View style={styles.wrap}>
      <EmptyState
        title={title}
        message={message}
        icon="search-outline"
        actionTitle={query ? t('discoveryRequestCustomMealCta') : t('discoveryFilterClearAll')}
        onAction={query ? onRequestCustomMeal : onClearFilters}
      />

      {query && hasActiveFilters ? (
        <View style={styles.secondaryActionWrap}>
          <Button
            title={t('discoveryFilterClearAll')}
            variant="secondary"
            size="sm"
            onPress={onClearFilters}
          />
        </View>
      ) : null}

      {closeMatches.length > 0 ? (
        <View style={styles.closeSection}>
          <SectionHeader
            title={t('discoveryCloseMatchesTitle')}
            style={styles.sectionHeader}
          />
          <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
            {closeMatches.map((dish) => (
              <View key={dish.menuItemId} style={isTwoCol ? styles.twoColItem : undefined}>
                <ExploreDishCard
                  dish={dish}
                  service={service}
                  onPress={() => onOpenRestaurant(dish.restaurantId)}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.sm,
    },
    secondaryActionWrap: {
      alignItems: 'center',
      marginTop: -Spacing.sm,
    },
    closeSection: {
      marginTop: Spacing.md,
    },
    sectionHeader: {
      paddingHorizontal: 0,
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
      width: '48.8%',
    },
  });
