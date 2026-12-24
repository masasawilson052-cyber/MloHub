import React, { useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useCart } from '../../context/CartContext';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ExploreDishItem } from '../../types/exploreSearch';
import { formatTzs } from '../../utils/formatters';
import { Icon } from '../ui/Icon';
import { pickLocalized } from './groupMixedResults';

export interface DishResultRowProps {
  dish: ExploreDishItem;
  isFavourite: boolean;
  onToggleFavourite: (_menuItemId: string) => void;
  onPress: (_dish: ExploreDishItem) => void;
}

export const DishResultRow: React.FC<DishResultRowProps> = ({
  dish,
  isFavourite,
  onToggleFavourite,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { requestAddToCart, isDishAddPending } = useCartInteraction();
  const { items, updateQuantity } = useCart();
  const thumbRef = useRef<View | null>(null);

  const dishName = pickLocalized(language, dish.nameEn, dish.nameSw);
  const photoUri = dish.photoCardUrl || dish.imageUrl;
  const isClosed = !dish.isOpenNow;
  const isBusy = Boolean(dish.isBusy || dish.etaMax > 45);
  const isPending = isDishAddPending(dish.menuItemId);
  const qty = items.filter((i) => i.dishId === dish.menuItemId).reduce((sum, i) => sum + i.quantity, 0);

  const handleDelta = (delta: number) => {
    const line = items.find((i) => i.dishId === dish.menuItemId);
    if (line) updateQuantity(line.cartLineId || line.dishId, line.quantity + delta);
  };

  const handleAdd = () => {
    if (isClosed || isPending) return;
    void requestAddToCart(
      {
        dishId: dish.menuItemId,
        dishName: dish.nameEn,
        dishNameSwahili: dish.nameSw,
        description: dish.descriptionEn || undefined,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurantName,
        branchId: dish.branchId,
        priceTzs: dish.priceTzs,
        imageUrl: photoUri || undefined,
      },
      { sourceRef: thumbRef }
    );
  };

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: colors.cardElevated,
          borderColor: colors.border,
          opacity: isClosed ? 0.62 : 1,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => onPress(dish)}
        activeOpacity={0.85}
        style={styles.mainTap}
        accessibilityRole="button"
        accessibilityLabel={dishName}
      >
        <View ref={thumbRef} style={[styles.thumbWrap, { backgroundColor: colors.surfaceMuted }]}>
          {photoUri ? (
            <AppImage source={photoUri} preset="dishCard" fallbackName={dishName} style={styles.thumb} />
          ) : (
            <Icon name="food" size={24} color={colors.textMuted} />
          )}
        </View>

        <View style={styles.body}>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
            {dishName}
          </Text>
          <Text style={[styles.price, { color: colors.textPrimary }]}>
            {formatTzs(dish.priceTzs)}
          </Text>
          <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
            {dish.restaurantName}
            {!isClosed ? ` · ${dish.etaMin}–${dish.etaMax} min` : ''}
          </Text>

          {isClosed && dish.nextOpenAt ? (
            <Text style={[styles.closedText, { color: colors.warning }]}>
              {t('searchOpensAt', { time: dish.nextOpenAt })}
            </Text>
          ) : isBusy ? (
            <Text style={[styles.busyText, { color: colors.warning }]}>
              {t('searchEtaBusyWarning', { min: dish.etaMin, max: dish.etaMax })}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>

      <View style={styles.actions}>
        <TouchableOpacity
          onPress={(e) => { e?.stopPropagation?.(); onToggleFavourite(dish.menuItemId); }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('savedFavorites')}
          accessibilityState={{ selected: isFavourite }}
          style={styles.heartBtn}
        >
          <Icon
            name="heart"
            size={18}
            color={isFavourite ? colors.primary : colors.textMuted}
          />
        </TouchableOpacity>

        {!isClosed ? (
          qty > 0 ? (
            <View style={[styles.stepper, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); handleDelta(-1); }}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${dishName}`}
              >
                <Icon name="remove" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={[styles.stepQty, { color: colors.textPrimary }]}>{qty}</Text>
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); handleDelta(1); }}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${dishName}`}
              >
                <Icon name="add" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={(e) => { e?.stopPropagation?.(); handleAdd(); }}
              disabled={isPending}
              style={[
                styles.addBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: isPending ? 0.6 : 1,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={t('searchAddToCartA11y', { name: dishName })}
            >
              <Icon name="add" size={18} color={colors.textInverse} />
            </TouchableOpacity>
          )
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.md,
  },
  mainTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  thumbWrap: {
    width: 72,
    height: 72,
    borderRadius: Radii.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: 72,
    height: 72,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...Typography.label,
  },
  price: {
    ...Typography.label,
  },
  meta: {
    ...Typography.caption,
  },
  closedText: {
    ...Typography.caption,
  },
  busyText: {
    ...Typography.caption,
  },
  actions: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  heartBtn: {
    padding: 4,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 2,
  },
  stepBtn: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  stepQty: { ...Typography.bodySmall, fontWeight: '800', minWidth: 16, textAlign: 'center' },
});
