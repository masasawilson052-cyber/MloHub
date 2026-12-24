import React, { useMemo } from 'react';
import { View, FlatList, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useCartInteractionContext } from '../../context/CartInteractionContext';
import { analytics } from '../../services/analytics';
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
  onPressCard?: (_dish: FlattenedOrderAgainDish) => void;
  onPressAdd?: (_dish: FlattenedOrderAgainDish, _sourceRef: React.RefObject<View | null>) => void;
  getQty?: (_dishId: string) => number;
  onDeltaDish?: (_dishId: string, _delta: number) => void;
}

export const OrderAgainRail: React.FC<OrderAgainRailProps> = ({
  orderAgain,
  onSeeAll,
  onPressCard,
  onPressAdd,
  getQty,
  onDeltaDish,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { items, updateQuantity } = useCart();
  const { requestAddToCart, openDishSheet } = useCartInteractionContext();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const dishes = useMemo(() => flattenOrderAgainDishes(orderAgain, 10), [orderAgain]);
  if (dishes.length === 0) return null;

  const handlePressCard = onPressCard ?? ((dish: FlattenedOrderAgainDish) => {
    void openDishSheet({
      branchId: dish.branchId, restaurantId: dish.restaurantId, restaurantName: dish.restaurantName,
      dishId: dish.menuItemId, dishName: dish.itemName, priceTzs: dish.priceTzs, basePriceTzs: dish.priceTzs,
      imageUrl: dish.photoCardUrl ?? undefined, quantity: 1,
    });
  });

  const handlePressAdd = onPressAdd ?? ((dish: FlattenedOrderAgainDish, sourceRef: React.RefObject<View | null>) => {
    analytics.track('home_order_again_add', { menu_item_id: dish.menuItemId, restaurant_id: dish.restaurantId });
    void requestAddToCart({
      branchId: dish.branchId, restaurantId: dish.restaurantId, restaurantName: dish.restaurantName,
      dishId: dish.menuItemId, dishName: dish.itemName, priceTzs: dish.priceTzs, basePriceTzs: dish.priceTzs,
      imageUrl: dish.photoCardUrl ?? undefined, quantity: 1,
    }, { sourceRef });
  });

  const resolveQty = getQty ?? ((dishId: string) =>
    items.filter((i) => i.dishId === dishId).reduce((sum, i) => sum + i.quantity, 0));

  const handleDelta = onDeltaDish ?? ((dishId: string, delta: number) => {
    const line = items.find((i) => i.dishId === dishId);
    if (line) updateQuantity(line.cartLineId || line.dishId, line.quantity + delta);
  });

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
              qty={resolveQty(dish.menuItemId)}
              onPressCard={handlePressCard}
              onPressAdd={handlePressAdd}
              onDelta={handleDelta}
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
              qty={resolveQty(item.menuItemId)}
              onPressCard={handlePressCard}
              onPressAdd={handlePressAdd}
              onDelta={handleDelta}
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
