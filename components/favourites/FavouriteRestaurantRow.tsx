import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { FavouriteRestaurantItem } from '../../repositories/favourites.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui/Icon';
import { HeartButton } from './HeartButton';

export interface FavouriteRestaurantRowProps {
  restaurant: FavouriteRestaurantItem;
  onToggleHeart: (_restaurantId: string) => void;
  onPress: (_restaurant: FavouriteRestaurantItem) => void;
}

export const FavouriteRestaurantRow: React.FC<FavouriteRestaurantRowProps> = ({
  restaurant,
  onToggleHeart,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const metaParts: string[] = [];
  if (restaurant.etaMin != null && restaurant.etaMax != null) {
    metaParts.push(`${restaurant.etaMin}–${restaurant.etaMax} min`);
  }
  if (restaurant.area) {
    metaParts.push(restaurant.area);
  }

  return (
    <TouchableOpacity
      onPress={() => onPress(restaurant)}
      activeOpacity={0.85}
      style={[
        styles.row,
        { backgroundColor: colors.cardElevated, borderColor: colors.border },
      ]}
      accessibilityRole="button"
    >
      <View style={[styles.photoWrap, { backgroundColor: colors.surfaceMuted }]}>
        {restaurant.coverPhoto ? (
          <AppImage source={restaurant.coverPhoto} preset="cover" fallbackName={restaurant.name} style={styles.photo} borderRadius={0} />
        ) : (
          <Icon name="store" size={22} color={colors.textMuted} />
        )}
      </View>

      <View style={styles.body}>
        <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
          {restaurant.name}
        </Text>
        <View style={styles.metaRow}>
          {restaurant.rating != null ? (
            <View style={styles.ratingRow}>
              <Icon name="star" size={12} color={colors.warning} />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {restaurant.rating.toFixed(1)}
              </Text>
            </View>
          ) : null}
          {metaParts.length > 0 ? (
            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
              {metaParts.join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>

      {restaurant.openNow ? (
        <View style={[styles.pill, { backgroundColor: colors.successSoft }]}>
          <Text style={[styles.pillText, { color: colors.success }]}>
            {t('favouritesOpenPill')}
          </Text>
        </View>
      ) : restaurant.nextOpenAt ? (
        <View style={[styles.pill, { backgroundColor: colors.surfaceMuted }]}>
          <Text style={[styles.pillText, { color: colors.textSecondary }]}>
            {t('favouritesOpensAt', { time: restaurant.nextOpenAt })}
          </Text>
        </View>
      ) : null}

      <HeartButton
        saved
        onPress={() => onToggleHeart(restaurant.id)}
        accessibilityLabel={t('savedFavorites')}
        size={18}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  photoWrap: {
    width: 56,
    height: 56,
    borderRadius: Radii.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: {
    width: 56,
    height: 56,
  },
  body: {
    flex: 1,
    gap: 3,
  },
  name: {
    ...Typography.label,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  meta: {
    ...Typography.caption,
  },
  pill: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
  },
  pillText: {
    ...Typography.caption,
  },
});
