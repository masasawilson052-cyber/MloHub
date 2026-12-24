import React, { useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useCart } from '../../context/CartContext';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { FavouriteDishItem } from '../../repositories/favourites.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { pickLocalized } from '../search/groupMixedResults';
import { Icon } from '../ui/Icon';
import { HeartButton } from './HeartButton';

export interface FavouriteDishCardProps {
  dish: FavouriteDishItem;
  onToggleHeart: (_dishId: string) => void;
  onPress: (_dish: FavouriteDishItem) => void;
}

export const FavouriteDishCard: React.FC<FavouriteDishCardProps> = ({
  dish,
  onToggleHeart,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { requestAddToCart, isDishAddPending } = useCartInteraction();
  const { items, updateQuantity } = useCart();
  const thumbRef = useRef<View | null>(null);

  const name = pickLocalized(language, dish.nameEn, dish.nameSw);
  const isClosed = !dish.openNow;
  const isSoldOut = dish.isSoldOutToday || !dish.isAvailable;
  const canAdd = !isClosed && !isSoldOut;
  const isPending = isDishAddPending(dish.id);
  const qty = items.filter((i) => i.dishId === dish.id).reduce((sum, i) => sum + i.quantity, 0);

  const handleDelta = (delta: number) => {
    const line = items.find((i) => i.dishId === dish.id);
    if (line) updateQuantity(line.cartLineId || line.dishId, line.quantity + delta);
  };

  const handleAdd = () => {
    if (!canAdd || isPending) return;
    void requestAddToCart(
      {
        dishId: dish.id,
        dishName: dish.nameEn,
        dishNameSwahili: dish.nameSw,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurantName,
        branchId: dish.branchId || '',
        priceTzs: dish.priceTzs,
        imageUrl: dish.imageUrl,
      },
      { sourceRef: thumbRef }
    );
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.cardElevated,
          borderColor: colors.border,
          opacity: isClosed ? 0.62 : 1,
        },
      ]}
    >
      <View ref={thumbRef} style={[styles.photoWrap, { backgroundColor: colors.surfaceMuted }]}>
        <TouchableOpacity
          onPress={() => onPress(dish)}
          activeOpacity={0.85}
          style={styles.photo}
          accessibilityRole="button"
          accessibilityLabel={name}
        >
          {dish.imageUrl ? (
            <AppImage source={dish.imageUrl} preset="dishCard" fallbackName={dish.nameEn || dish.nameSw} style={styles.photo} borderRadius={0} />
          ) : (
            <Icon name="food" size={26} color={colors.textMuted} />
          )}
        </TouchableOpacity>
        <View style={styles.heartOverlay}>
          <HeartButton
            saved
            onPress={() => onToggleHeart(dish.id)}
            accessibilityLabel={t('savedFavorites')}
            size={18}
          />
        </View>
      </View>

      <View style={styles.body}>
        <TouchableOpacity onPress={() => onPress(dish)} activeOpacity={0.85} accessibilityRole="button">
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.restaurant, { color: colors.textSecondary }]} numberOfLines={1}>
            {dish.restaurantName}
            {dish.isBusy ? (
              <Text style={{ color: colors.warning }}>{` ${t('favouritesBusySuffix')}`}</Text>
            ) : null}
          </Text>
        </TouchableOpacity>

        <View style={styles.footer}>
          <Text style={[styles.price, { color: colors.textPrimary }]}>
            {formatTzs(dish.priceTzs)}
          </Text>
          {isClosed && dish.nextOpenAt ? (
            <Text style={[styles.statusMuted, { color: colors.warning }]}>
              {t('favouritesOpensAt', { time: dish.nextOpenAt })}
            </Text>
          ) : isSoldOut ? (
            <Text style={[styles.statusMuted, { color: colors.error }]}>
              {t('favouritesSoldOut')}
            </Text>
          ) : qty > 0 ? (
            <View style={[styles.stepper, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); handleDelta(-1); }}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${name}`}
              >
                <Icon name="remove" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={[styles.stepQty, { color: colors.textPrimary }]}>{qty}</Text>
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); handleDelta(1); }}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${name}`}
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
                { backgroundColor: colors.primary, opacity: isPending ? 0.6 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={[styles.addText, { color: colors.textInverse }]}>
                {t('favouritesAddBtn')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  photoWrap: {
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  heartOverlay: {
    position: 'absolute',
    top: Spacing.xs,
    right: Spacing.xs,
    borderRadius: Radii.pill,
    padding: 4,
  },
  body: {
    padding: Spacing.sm,
    gap: 3,
  },
  title: {
    ...Typography.label,
  },
  restaurant: {
    ...Typography.caption,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: Spacing.xs,
  },
  price: {
    ...Typography.label,
  },
  statusMuted: {
    ...Typography.caption,
  },
  addBtn: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
  },
  addText: {
    ...Typography.caption,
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
  stepBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  stepQty: { ...Typography.caption, fontWeight: '800', minWidth: 16, textAlign: 'center' },
});
