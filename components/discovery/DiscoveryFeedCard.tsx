import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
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
import { formatNumber } from '../../utils/format';

export interface DiscoveryFeedCardProps {
  item: DiscoveryFeedItem;
  service: DiscoveryServiceMode;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onPress: () => void;
  offerLabel?: string | null;
  priority?: 'low' | 'normal' | 'high';
  isAboveFold?: boolean;
}

export const DiscoveryFeedCard: React.FC<DiscoveryFeedCardProps> = ({
  item,
  service,
  isFavorite = false,
  onToggleFavorite,
  onPress,
  offerLabel,
  priority = 'normal',
  isAboveFold = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const distanceText = formatDistanceLabel(item.distanceM);
  const areaDistanceLine = [item.areaLabel, distanceText].filter(Boolean).join(' · ');
  const opensAt = !item.openNow ? formatOpensAtEat(item.nextOpenAt) : null;
  const etaText = t('discoveryEtaWindow')
    .replace('{min}', String(item.etaMin))
    .replace('{max}', String(item.etaMax));

  const showRealRating = item.rating != null && item.reviewsCount >= 3;
  const isTakeawayOnly = service === 'PICKUP' || !item.canDeliver || item.resultGroup === 'FARTHER_AWAY';

  const feeText = isTakeawayOnly
    ? t('discoveryBadgeTakeawayOnly')
    : item.deliveryFeeFromTzs != null
      ? item.deliveryFeeFromTzs === 0
        ? t('discoveryFreeDelivery')
        : t('discoveryDeliveryFrom').replace('{amount}', formatNumber(item.deliveryFeeFromTzs))
      : t('discoveryBadgeTakeawayOnly');

  const minPriceLabel =
    item.minPriceTzs != null && item.minPriceTzs > 0
      ? t('discoveryMealsFrom').replace('{amount}', formatNumber(item.minPriceTzs))
      : null;

  const closedLabel = item.isPaused
    ? t('discoveryBadgePaused')
    : opensAt
      ? t('discoveryOpensAt').replace('{time}', opensAt)
      : t('discoveryBadgeClosed');

  const cuisineIcon = getCuisineIcon(item.cuisine);

  return (
    <Card
      variant="elevated"
      padding="none"
      onPress={onPress}
      style={[styles.card, !item.openNow && styles.closedCard]}
    >
      <View style={styles.mediaWrap}>
        {item.coverImageUrl ? (
          <FoodImage
            source={item.coverImageUrl}
            cardSource={item.coverCardUrl || undefined}
            targetWidth={480}
            style={StyleSheet.absoluteFill}
            priority={priority}
            isAboveFold={isAboveFold}
            alt={item.restaurantName}
          />
        ) : (
          <View style={styles.mediaFallback}>
            <View style={styles.fallbackIconCircle}>
              <Ionicons name={cuisineIcon} size={28} color={colors.onPrimary} />
            </View>
          </View>
        )}

        {!item.openNow ? <View style={styles.closedScrim} /> : null}

        <View style={styles.topRow}>
          <View style={styles.badgeCluster}>
            {!item.openNow ? (
              <Badge label={closedLabel} variant="neutral" size="sm" />
            ) : item.isBusy ? (
              <Badge label={t('discoveryBadgeBusy')} variant="warning" size="sm" />
            ) : null}
            {item.isNew ? <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" /> : null}
            {item.kitchenVerified ? (
              <Badge label={t('discoveryBadgeVerifiedKitchen')} variant="success" size="sm" />
            ) : null}
          </View>

          {onToggleFavorite ? (
            <TouchableOpacity
              onPress={onToggleFavorite}
              style={styles.favButton}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('savedFavorites')}
            >
              <Ionicons
                name={isFavorite ? 'heart' : 'heart-outline'}
                size={18}
                color={isFavorite ? colors.error : colors.textPrimary}
              />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          {item.logoUrl ? (
            <Image
              source={{ uri: item.logoUrl }}
              style={styles.logoAvatar}
              resizeMode="cover"
              accessibilityLabel={item.restaurantName}
            />
          ) : (
            <View style={styles.logoFallback}>
              <Ionicons name={cuisineIcon} size={16} color={colors.primary} />
            </View>
          )}

          <View style={styles.titleCol}>
            <Text style={styles.title} numberOfLines={1}>
              {item.restaurantName}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {item.cuisine}
            </Text>
          </View>

          <View style={styles.ratingCol}>
            {showRealRating ? (
              <View style={styles.ratingPill}>
                <Ionicons name="star" size={13} color={colors.warning} />
                <Text style={styles.ratingValue}>{item.rating!.toFixed(1)}</Text>
                <Text style={styles.reviewCount}>({item.reviewsCount})</Text>
              </View>
            ) : (
              <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
            )}
          </View>
        </View>

        <View style={styles.metaRow}>
          {areaDistanceLine ? (
            <View style={styles.metaItem}>
              <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.metaText} numberOfLines={1}>
                {areaDistanceLine}
              </Text>
            </View>
          ) : null}

          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.metaText}>{etaText}</Text>
          </View>
        </View>

        <View style={styles.priceRow}>
          <View style={styles.metaItem}>
            <Ionicons
              name={isTakeawayOnly ? 'bag-handle-outline' : 'bicycle-outline'}
              size={14}
              color={isTakeawayOnly ? colors.warning : colors.textSecondary}
            />
            <Text style={isTakeawayOnly ? styles.takeawayText : styles.metaText}>{feeText}</Text>
          </View>

          {minPriceLabel ? (
            <View style={styles.metaItem}>
              <Ionicons name="pricetag-outline" size={13} color={colors.primary} />
              <Text style={styles.priceText}>{minPriceLabel}</Text>
            </View>
          ) : null}
        </View>

        {offerLabel ? (
          <View style={styles.offerPill}>
            <Ionicons name="pricetag" size={12} color={colors.primary} />
            <Text style={styles.offerPillText} numberOfLines={1}>
              {offerLabel}
            </Text>
          </View>
        ) : null}
      </View>
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      overflow: 'hidden',
      marginBottom: Spacing.md,
    },
    closedCard: {
      opacity: 0.74,
    },
    mediaWrap: {
      height: 152,
      width: '100%',
      backgroundColor: colors.primarySoft,
      position: 'relative',
    },
    mediaFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    fallbackIconCircle: {
      width: 56,
      height: 56,
      borderRadius: Radii.full,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closedScrim: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.overlay,
    },
    topRow: {
      position: 'absolute',
      top: Spacing.sm,
      left: Spacing.sm,
      right: Spacing.sm,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: Spacing.xs,
    },
    badgeCluster: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
      flex: 1,
    },
    favButton: {
      width: 34,
      height: 34,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    body: {
      padding: Spacing.md,
      gap: Spacing.xs + 2,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    logoAvatar: {
      width: 36,
      height: 36,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    logoFallback: {
      width: 36,
      height: 36,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleCol: {
      flex: 1,
    },
    title: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    subtitle: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      marginTop: 1,
    },
    ratingCol: {
      alignItems: 'flex-end',
    },
    ratingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xxs + 1,
      borderRadius: Radii.full,
    },
    ratingValue: {
      ...Typography.labelLarge,
      color: colors.textPrimary,
    },
    reviewCount: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
    metaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Spacing.md,
    },
    priceRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      paddingTop: Spacing.xxs,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      flexShrink: 1,
    },
    metaText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    takeawayText: {
      ...Typography.labelLarge,
      color: colors.warning,
    },
    priceText: {
      ...Typography.labelLarge,
      color: colors.primary,
    },
    offerPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start',
      marginTop: Spacing.xs,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 3,
      borderRadius: Radii.full,
      backgroundColor: colors.primarySoft,
    },
    offerPillText: {
      ...Typography.caption,
      color: colors.primary,
      fontWeight: '700',
    },
  });
