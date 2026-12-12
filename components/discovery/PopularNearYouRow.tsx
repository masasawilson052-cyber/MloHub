import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { HomePopularDish } from '../../types/discoveryFeed';
import { PopularDishCard } from './PopularDishCard';
import { PopularDishSkeleton } from './FeedCardSkeleton';
import { SectionHeader } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';

export interface PopularNearYouRowProps {
  dishes: HomePopularDish[];
  isLoading: boolean;
  onSeeAll: () => void;
  onSelectDish: (dish: HomePopularDish) => void;
}

export const PopularNearYouRow: React.FC<PopularNearYouRowProps> = ({
  dishes,
  isLoading,
  onSeeAll,
  onSelectDish,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!isLoading && dishes.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={t('discoveryPopularDishesTitle')}
        actionText={t('discoverySeeAll')}
        onAction={onSeeAll}
        style={styles.sectionHeader}
      />
      {isLoading ? (
        <PopularDishSkeleton count={3} />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalRow}
        >
          {dishes.map((dish, idx) => (
            <PopularDishCard
              key={dish.menuItemId}
              dish={dish}
              onPress={() => onSelectDish(dish)}
              priority={idx < 2 ? 'high' : 'normal'}
              isAboveFold={idx < 2}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      marginBottom: Spacing.md,
    },
    sectionHeader: {
      paddingHorizontal: 0,
      marginTop: Spacing.xs,
      marginBottom: Spacing.xs,
    },
    horizontalRow: {
      gap: Spacing.sm + 4,
      paddingRight: Spacing.sm,
      paddingBottom: Spacing.xs,
    },
  });
