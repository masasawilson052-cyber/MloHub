import { pickLocalized } from '../../i18n/translate';
import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ExploreDishItem } from '../../types/exploreSearch';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { formatDistanceLabel, formatOpensAtEat } from '../../repositories/discoveryFeed.repository';
import { getCuisineIcon } from './cuisineIcon';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { FoodImage } from '../ui/FoodImage';

import { translate } from '../../i18n/translate';
import { formatMoney, formatNumber } from '../../utils/format';
export interface ExploreDishCardProps {
  dish: ExploreDishItem;
  service: DiscoveryServiceMode;
  onPress: () => void;
  priority?: 'low' | 'normal' | 'high';
  isAboveFold?: boolean;
}

export const ExploreDishCard: React.FC<ExploreDishCardProps> = ({
  dish,
  service,
  onPress,
  priority = 'normal',
  isAboveFold = false,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const primaryName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
  const secondaryRaw = pickLocalized(language, dish.nameSw, dish.nameEn);
  const secondaryName =
    secondaryRaw && secondaryRaw.trim().toLowerCase() !== primaryName.trim().toLowerCase()
      ? secondaryRaw
      : null;

  const distanceText = formatDistanceLabel(dish.distanceM);
  const placeLine = [dish.restaurantName, dish.areaLabel, distanceText].filter(Boolean).join(' · ');
  const etaText = t('discoveryEtaWindow')
    .replace('{min}', String(dish.etaMin))
    .replace('{max}', String(dish.etaMax));

  const isTakeawayOnly = service === 'PICKUP' || !dish.canDeliver || dish.resultGroup === 'FARTHER_AWAY';
  const feeText = isTakeawayOnly
    ? t('discoveryBadgeTakeawayOnly')
    : dish.deliveryFeeFromTzs != null
      ? dish.deliveryFeeFromTzs === 0
        ? t('discoveryFreeDelivery')
        : t('discoveryDeliveryFrom').replace('{amount}', formatNumber(dish.deliveryFeeFromTzs))
      : t('discoveryBadgeTakeawayOnly');

  const opensAt = !dish.isOpenNow ? formatOpensAtEat(dish.nextOpenAt) : null;
  const closedLabel = opensAt
    ? t('discoveryOpensAt').replace('{time}', opensAt)
    : t('discoveryBadgeClosed');

  return (
    <Card
      variant="elevated"
      padding="none"
      onPress={onPress}
      style={[styles.card, !dish.isOpenNow && styles.closedCard]}
    >
      <View style={styles.row}>
        <View style={styles.imageWrap}>
          {dish.imageUrl || dish.photoCardUrl ? (
            <FoodImage
              source={dish.imageUrl || dish.photoCardUrl || ''}
              cardSource={dish.photoCardUrl || undefined}
              targetWidth={320}
              style={StyleSheet.absoluteFill}
              priority={priority}
              isAboveFold={isAboveFold}
              alt={primaryName}
            />
          ) : (
            <View style={styles.imageFallback}>
              <Ionicons name={getCuisineIcon(dish.cuisine)} size={28} color={colors.primary} />
            </View>
          )}
          {!dish.isOpenNow ? (
            <View style={styles.closedBadgeWrap}>
              <Badge label={closedLabel} variant="neutral" size="sm" />
            </View>
          ) : null}
        </View>

        <View style={styles.body}>
          <View style={styles.topRow}>
            <View style={styles.nameCol}>
              <Text style={styles.dishName} numberOfLines={1}>
                {primaryName}
              </Text>
              {secondaryName ? (
                <Text style={styles.secondaryName} numberOfLines={1}>
                  {secondaryName}
                </Text>
              ) : null}
            </View>
            <Text style={styles.price}>{formatMoney(dish.priceTzs)}</Text>
          </View>

          <Text style={styles.placeLine} numberOfLines={1}>
            {placeLine}
          </Text>

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.metaText}>{etaText}</Text>
            </View>

            <View style={styles.metaItem}>
              <Ionicons
                name={isTakeawayOnly ? 'bag-handle-outline' : 'bicycle-outline'}
                size={13}
                color={isTakeawayOnly ? colors.warning : colors.textSecondary}
              />
              <Text style={isTakeawayOnly ? styles.takeawayText : styles.metaText} numberOfLines={1}>
                {feeText}
              </Text>
            </View>

            {dish.rating != null ? (
              <View style={styles.metaItem}>
                <Ionicons name="star" size={13} color={colors.warning} />
                <Text style={styles.metaText}>{dish.rating.toFixed(1)}</Text>
              </View>
            ) : (
              <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
            )}

            {dish.kitchenVerified ? (
              <Ionicons name="shield-checkmark" size={14} color={colors.success} />
            ) : null}
          </View>
        </View>
      </View>
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      overflow: 'hidden',
      marginBottom: Spacing.sm,
    },
    closedCard: {
      opacity: 0.72,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
    },
    imageWrap: {
      width: 104,
      minHeight: 108,
      backgroundColor: colors.primarySoft,
      position: 'relative',
    },
    imageFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    closedBadgeWrap: {
      position: 'absolute',
      top: Spacing.xs,
      left: Spacing.xs,
    },
    body: {
      flex: 1,
      padding: Spacing.sm + 2,
      justifyContent: 'space-between',
      gap: Spacing.xxs + 2,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Spacing.xs,
    },
    nameCol: {
      flex: 1,
    },
    dishName: {
      ...Typography.bodySemiBold,
      color: colors.textPrimary,
    },
    secondaryName: {
      ...Typography.caption,
      color: colors.textMuted,
      marginTop: 1,
    },
    price: {
      ...Typography.price,
      color: colors.primary,
    },
    placeLine: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    metaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.xxs,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      flexShrink: 1,
    },
    metaText: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
    takeawayText: {
      ...Typography.labelSmall,
      color: colors.warning,
    },
  });
