import React, { useMemo } from 'react';
import { View, FlatList, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { SectionHeader } from '../ui';
import { HomeOrderAgainItem } from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { flattenOrderAgainDishes, FlattenedOrderAgainDish } from './orderAgainHelpers';
import { OrderAgainDishCard } from './OrderAgainDishCard';

export interface OrderAgainRailProps {
  orderAgain: HomeOrderAgainItem[];
  onSeeAll: () => void;
  onPressCard: (_dish: FlattenedOrderAgainDish) => void;
  onPressAdd: (_dish: FlattenedOrderAgainDish, _sourceRef: React.RefObject<View | null>) => void;
}

export const OrderAgainRail: React.FC<OrderAgainRailProps> = ({
  orderAgain,
  onSeeAll,
  onPressCard,
  onPressAdd,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const dishes = useMemo(() => flattenOrderAgainDishes(orderAgain, 10), [orderAgain]);
  if (dishes.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={t('homeOrderAgainTitle')}
        actionText={t('homeSeeAll')}
        onAction={onSeeAll}
      />

      {isDesktop ? (
        <View style={styles.desktopRow}>
          {dishes.slice(0, 5).map((dish) => (
            <OrderAgainDishCard
              key={dish.menuItemId}
              dish={dish}
              onPressCard={onPressCard}
              onPressAdd={onPressAdd}
              fullWidth
            />
          ))}
        </View>
      ) : (
        <FlatList
          horizontal
          data={dishes}
          keyExtractor={(item) => item.menuItemId}
          initialNumToRender={5}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <OrderAgainDishCard
              dish={item}
              onPressCard={onPressCard}
              onPressAdd={onPressAdd}
            />
          )}
        />
      )}
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      marginTop: Spacing.md,
    },
    listContent: {
      paddingHorizontal: Spacing.md,
      gap: Spacing.sm + 4,
    },
    desktopRow: {
      flexDirection: 'row',
      paddingHorizontal: Spacing.md,
      gap: Spacing.md,
    },
  });
