import React, { useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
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
  const thumbRef = useRef<View | null>(null);

  const name = pickLocalized(language, dish.nameEn, dish.nameSw);
  const isClosed = !dish.openNow;
  const isSoldOut = dish.isSoldOutToday || !dish.isAvailable;
  const canAdd = !isClosed && !isSoldOut;
  const isPending = isDishAddPending(dish.id);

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
    <TouchableOpacity
      onPress={() => onPress(dish)}
      activeOpacity={0.85}
      style={[
        styles.card,
        {
          backgroundColor: colors.cardElevated,
          borderColor: colors.border,
          opacity: isClosed ? 0.62 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      <View ref={thumbRef} style={[styles.photoWrap, { backgroundColor: colors.surfaceMuted }]}>
        {dish.imageUrl ? (
          <AppImage source={dish.imageUrl} preset="dishCard" fallbackName={dish.nameEn || dish.nameSw} style={styles.photo} borderRadius={0} />
        ) : (
          <Icon name="food" size={26} color={colors.textMuted} />
        )}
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
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.restaurant, { color: colors.textSecondary }]} numberOfLines={1}>
          {dish.restaurantName}
          {dish.isBusy ? (
            <Text style={{ color: colors.warning }}>{` ${t('favouritesBusySuffix')}`}</Text>
          ) : null}
        </Text>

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
          ) : (
            <TouchableOpacity
              onPress={handleAdd}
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
    </TouchableOpacity>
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
});
