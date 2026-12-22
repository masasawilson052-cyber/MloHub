import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryFeedItem } from '../../types/discoveryFeed';
import { formatTzs } from '../../utils/formatters';
import { Icon } from '../ui/Icon';

export interface RestaurantResultCardProps {
  restaurant: DiscoveryFeedItem;
  whyMatchedTerm?: string | null;
  onPress: (_restaurant: DiscoveryFeedItem) => void;
}

export const RestaurantResultCard: React.FC<RestaurantResultCardProps> = ({
  restaurant,
  whyMatchedTerm,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const coverUri = restaurant.coverCardUrl || restaurant.coverImageUrl || restaurant.logoUrl;
  const isClosed = !restaurant.openNow;

  return (
    <TouchableOpacity
      onPress={() => onPress(restaurant)}
      activeOpacity={0.85}
      style={[
        styles.card,
        {
          backgroundColor: colors.cardElevated,
          borderColor: colors.border,
          opacity: isClosed ? 0.65 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      <View style={[styles.coverWrap, { backgroundColor: colors.surfaceMuted }]}>
        {coverUri ? (
          <AppImage source={coverUri} preset="cover" fallbackName={restaurant.restaurantName} style={styles.cover} />
        ) : (
          <Icon name="store" size={26} color={colors.textMuted} />
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
            {restaurant.restaurantName}
          </Text>
          {restaurant.rating != null ? (
            <View style={styles.ratingRow}>
              <Icon name="star" size={13} color={colors.warning} />
              <Text style={[styles.ratingText, { color: colors.textPrimary }]}>
                {restaurant.rating.toFixed(1)}
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
          {restaurant.cuisine}
          {restaurant.areaLabel ? ` · ${restaurant.areaLabel}` : ''}
        </Text>

        <View style={styles.footerRow}>
          {isClosed && restaurant.nextOpenAt ? (
            <Text style={[styles.closedText, { color: colors.warning }]}>
              {t('searchOpensAt', { time: restaurant.nextOpenAt })}
            </Text>
          ) : (
            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
              {`${restaurant.etaMin}–${restaurant.etaMax} min`}
              {restaurant.deliveryFeeFromTzs === 0
                ? ` · ${t('searchMapDeliveryFree')}`
                : restaurant.deliveryFeeFromTzs != null
                  ? ` · ${formatTzs(restaurant.deliveryFeeFromTzs)}`
                  : ''}
            </Text>
          )}
        </View>

        {whyMatchedTerm ? (
          <View style={[styles.whyPill, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.whyText, { color: colors.primary }]} numberOfLines={1}>
              {t('searchMatchedWhy', { term: whyMatchedTerm })}
            </Text>
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.md,
  },
  coverWrap: {
    width: 76,
    height: 76,
    borderRadius: Radii.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: {
    width: 76,
    height: 76,
  },
  body: {
    flex: 1,
    gap: 3,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  name: {
    ...Typography.label,
    flex: 1,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: {
    ...Typography.caption,
  },
  meta: {
    ...Typography.caption,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  closedText: {
    ...Typography.caption,
  },
  whyPill: {
    alignSelf: 'flex-start',
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    marginTop: 2,
  },
  whyText: {
    ...Typography.caption,
  },
});
