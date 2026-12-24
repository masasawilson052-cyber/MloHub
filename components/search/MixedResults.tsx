import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryFeedItem } from '../../types/discoveryFeed';
import { ExploreDishItem } from '../../types/exploreSearch';
import { Icon } from '../ui/Icon';
import { DishResultRow } from './DishResultRow';
import { RestaurantResultCard } from './RestaurantResultCard';
import { getRestaurantWhyMatchedTerm, groupMixedResults } from './groupMixedResults';
import { SearchScope } from './searchState';

export interface MixedResultsProps {
  query: string;
  scope: SearchScope;
  dishes: ExploreDishItem[];
  restaurants: DiscoveryFeedItem[];
  dishesTotalCount: number;
  restaurantsTotalCount: number;
  matchedTerm: string | null;
  matchedVia: 'EXACT' | 'SYNONYM' | 'FUZZY' | null;
  favouriteDishIds: Set<string>;
  onToggleFavourite: (_menuItemId: string) => void;
  onPressDish: (_dish: ExploreDishItem) => void;
  onPressRestaurant: (_restaurant: DiscoveryFeedItem) => void;
  onSelectTerm?: (_term: string) => void;
  onSearchOriginal?: (_origQuery: string) => void;
  isDesktop?: boolean;
}

export const MixedResults: React.FC<MixedResultsProps> = ({
  query,
  scope,
  dishes,
  restaurants,
  dishesTotalCount,
  restaurantsTotalCount,
  matchedTerm,
  matchedVia,
  favouriteDishIds,
  onToggleFavourite,
  onPressDish,
  onPressRestaurant,
  onSelectTerm,
  onSearchOriginal,
  isDesktop = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const grouped = groupMixedResults(dishes, restaurants);
  const showRestaurants = scope !== 'DISHES';
  const showDishes = scope !== 'RESTAURANTS';

  const renderDishGrid = (items: ExploreDishItem[]) => (
    <View style={isDesktop ? styles.grid2Col : styles.stack}>
      {items.map((dish) => (
        <View key={dish.menuItemId} style={isDesktop ? styles.gridItem : undefined}>
          <DishResultRow
            dish={dish}
            isFavourite={favouriteDishIds.has(dish.menuItemId)}
            onToggleFavourite={onToggleFavourite}
            onPress={onPressDish}
          />
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.container}>
      {matchedVia === 'FUZZY' && matchedTerm ? (
        <View style={styles.fuzzyInfoRow}>
          <Text style={[styles.fuzzyText, { color: colors.textSecondary }]}>
            {t('searchDidYouMeanPrefix')}
            <Text
              onPress={() => onSelectTerm?.(matchedTerm)}
              style={[styles.fuzzyLink, { color: colors.primary }]}
              accessibilityRole="link"
            >
              {matchedTerm}
            </Text>
            {'? '}
            <Text
              onPress={() => onSearchOriginal?.(query)}
              style={[styles.fuzzyOrigLink, { color: colors.textSecondary }]}
              accessibilityRole="link"
            >
              {t('searchInsteadFor', { term: query })}
            </Text>
          </Text>
        </View>
      ) : matchedVia === 'SYNONYM' && matchedTerm ? (
        <View
          style={[
            styles.synonymBanner,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
          ]}
        >
          <Icon name="info" size={15} color={colors.textSecondary} />
          <Text style={[styles.synonymText, { color: colors.textSecondary }]}>
            {t('searchMatchedSynonym', { term: matchedTerm })}
          </Text>
        </View>
      ) : null}

      {showRestaurants && grouped.primaryRestaurants.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('searchSectionRestaurants', { count: restaurantsTotalCount })}
          </Text>
          <View style={styles.stack}>
            {grouped.primaryRestaurants.map((rest) => (
              <RestaurantResultCard
                key={rest.branchId || rest.restaurantId}
                restaurant={rest}
                whyMatchedTerm={getRestaurantWhyMatchedTerm(rest, query, dishes)}
                onPress={onPressRestaurant}
              />
            ))}
          </View>
        </View>
      ) : null}

      {showDishes && grouped.mostOrderedDishes.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('searchSectionDishes', { count: dishesTotalCount })}
          </Text>
          <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
            {t('searchSectionMostOrdered')}
          </Text>
          {renderDishGrid(grouped.mostOrderedDishes)}
        </View>
      ) : null}

      {showDishes && grouped.cheapestDishes.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
            {t('searchSectionCheapest')}
          </Text>
          {renderDishGrid(grouped.cheapestDishes)}
        </View>
      ) : null}

      {showDishes && grouped.morePrimaryDishes.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
            {t('searchSectionMoreDishes')}
          </Text>
          {renderDishGrid(grouped.morePrimaryDishes)}
        </View>
      ) : null}

      {grouped.hasFartherAway &&
      ((showRestaurants && grouped.fartherRestaurants.length > 0) ||
        (showDishes && grouped.fartherDishes.length > 0)) ? (
        <View style={styles.section}>
          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
            <Text style={[styles.dividerText, { color: colors.textSecondary }]}>
              {t('searchFartherAwayDivider')}
            </Text>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          </View>

          {showRestaurants && grouped.fartherRestaurants.length > 0 ? (
            <View style={styles.stack}>
              {grouped.fartherRestaurants.map((rest) => (
                <RestaurantResultCard
                  key={`far-${rest.branchId || rest.restaurantId}`}
                  restaurant={rest}
                  whyMatchedTerm={getRestaurantWhyMatchedTerm(rest, query, dishes)}
                  onPress={onPressRestaurant}
                />
              ))}
            </View>
          ) : null}

          {showDishes && grouped.fartherDishes.length > 0
            ? renderDishGrid(grouped.fartherDishes)
            : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.lg,
  },
  synonymBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  synonymText: {
    ...Typography.caption,
    flex: 1,
  },
  fuzzyInfoRow: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  fuzzyText: {
    ...Typography.bodySmall,
  },
  fuzzyLink: {
    ...Typography.bodySmall,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  fuzzyOrigLink: {
    ...Typography.bodySmall,
    textDecorationLine: 'underline',
  },
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.heading,
  },
  subTitle: {
    ...Typography.label,
  },
  stack: {
    gap: Spacing.sm,
  },
  grid2Col: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  gridItem: {
    width: '49%',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginVertical: Spacing.xs,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    ...Typography.caption,
  },
});
