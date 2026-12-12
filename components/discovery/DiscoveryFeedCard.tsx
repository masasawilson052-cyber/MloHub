import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { formatDistanceLabel, formatOpensAtEat } from '../../repositories/discoveryFeed.repository';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { FoodImage } from '../ui/FoodImage';

export interface DiscoveryFeedCardProps {
  item: DiscoveryFeedItem;
  service: DiscoveryServiceMode;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onPress: () => void;
  onReserve?: () => void;
  priority?: 'low' | 'normal' | 'high';
  isAboveFold?: boolean;
}

export const DiscoveryFeedCard: React.FC<DiscoveryFeedCardProps> = ({
  item,
  service,
  isFavorite = false,
  onToggleFavorite,
  onPress,
  onReserve,
  priority = 'normal',
  isAboveFold = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const distanceText = formatDistanceLabel(item.distanceM);
  const opensAt = !item.openNow ? formatOpensAtEat(item.nextOpenAt) : null;
  const etaText = t('discoveryEtaWindow')
    .replace('{min}', String(item.etaMin))
    .replace('{max}', String(item.etaMax));

  const showRealRating = item.rating != null && item.reviewsCount >= 3;
  const deliveryFeeLabel =
    service === 'DELIVERY' && item.canDeliver && item.deliveryFeeFromTzs != null
      ? item.deliveryFeeFromTzs === 0
        ? t('discoveryFreeDelivery')
        : t('discoveryDeliveryFrom').replace('{amount}', item.deliveryFeeFromTzs.toLocaleString())
      : null;

  const minPriceLabel =
    item.minPriceTzs != null && item.minPriceTzs > 0
      ? t('discoveryMealsFrom').replace('{amount}', item.minPriceTzs.toLocaleString())
      : null;

  const statusBadge = item.openNow
    ? item.isBusy
      ? { label: t('discoveryBadgeBusy'), variant: 'warning' as const }
      : { label: t('discoveryBadgeOpen'), variant: 'success' as const }
    : item.isPaused
      ? { label: t('discoveryBadgePaused'), variant: 'warning' as const }
      : {
          label: opensAt ? t('discoveryOpensAt').replace('{time}', opensAt) : t('discoveryBadgeClosed'),
          variant: 'neutral' as const,
        };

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
            <Ionicons name="storefront-outline" size={32} color={colors.textMuted} />
          </View>
        )}

        <View style={styles.topRow}>
          <View style={styles.badgeCluster}>
            <Badge label={statusBadge.label} variant={statusBadge.variant} size="sm" />
            {item.isNew ? <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" /> : null}
            {item.resultGroup === 'FARTHER_AWAY' ? (
              <Badge label={t('discoveryBadgeTakeawayOnly')} variant="warning" size="sm" />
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
          <View style={styles.titleCol}>
            <Text style={styles.title} numberOfLines={1}>
              {item.restaurantName}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {[item.cuisine, item.areaLabel].filter(Boolean).join(' • ')}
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
          {distanceText ? (
            <View style={styles.metaItem}>
              <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.metaText}>{distanceText}</Text>
            </View>
          ) : null}

          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.metaText}>{etaText}</Text>
          </View>

          {item.kitchenVerified ? (
            <View style={styles.metaItem}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.success} />
              <Text style={styles.verifiedText}>{t('discoveryBadgeVerifiedKitchen')}</Text>
            </View>
          ) : null}
        </View>

        {(deliveryFeeLabel || minPriceLabel) ? (
          <View style={styles.priceRow}>
            {minPriceLabel ? (
              <View style={styles.metaItem}>
                <Ionicons name="pricetag-outline" size={13} color={colors.primary} />
                <Text style={styles.priceText}>{minPriceLabel}</Text>
              </View>
            ) : null}
            {deliveryFeeLabel ? (
              <View style={styles.metaItem}>
                <Ionicons name="bicycle-outline" size={14} color={colors.textSecondary} />
                <Text style={styles.metaText}>{deliveryFeeLabel}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          <Button
            title={t('discoveryViewMenu')}
            onPress={onPress}
            variant="primary"
            size="sm"
            style={styles.primaryAction}
          />
          {onReserve && item.dineInEnabled ? (
            <Button
              title={t('discoveryReserveTable')}
              onPress={onReserve}
              variant="secondary"
              size="sm"
            />
          ) : null}
        </View>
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
      opacity: 0.85,
    },
    mediaWrap: {
      height: 148,
      width: '100%',
      backgroundColor: colors.surfaceMuted,
      position: 'relative',
    },
    mediaFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceMuted,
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
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: Spacing.sm,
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
      marginTop: 2,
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
      gap: Spacing.md,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
    },
    metaText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    verifiedText: {
      ...Typography.labelSmall,
      color: colors.success,
    },
    priceText: {
      ...Typography.labelLarge,
      color: colors.primary,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.xs,
    },
    primaryAction: {
      flex: 1,
    },
  });
