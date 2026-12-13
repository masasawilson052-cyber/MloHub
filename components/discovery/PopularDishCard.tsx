import { pickLocalized } from '../../i18n/translate';
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HomePopularDish } from '../../types/discoveryFeed';
import { formatDistanceLabel } from '../../repositories/discoveryFeed.repository';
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
import { formatMoney } from '../../utils/format';
export interface PopularDishCardProps {
  dish: HomePopularDish;
  onPress: () => void;
  priority?: 'low' | 'normal' | 'high';
  isAboveFold?: boolean;
}

export const PopularDishCard: React.FC<PopularDishCardProps> = ({
  dish,
  onPress,
  priority = 'normal',
  isAboveFold = false,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [showTrustTooltip, setShowTrustTooltip] = useState(false);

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

  const showScarcity =
    dish.isSoldOutToday || (dish.remainingToday != null && dish.remainingToday > 0 && dish.remainingToday <= 3);

  const hasTrustIcon = dish.kitchenVerified || dish.isPriceVerified;
  const trustTooltipText = dish.kitchenVerified
    ? t('discoveryTrustKitchenTooltip')
    : t('discoveryTrustVerifiedTooltip');

  return (
    <Card variant="elevated" padding="none" onPress={onPress} style={styles.card}>
      <View style={styles.imageWrap}>
        {dish.photoUrl || dish.photoCardUrl ? (
          <FoodImage
            source={dish.photoUrl || dish.photoCardUrl || ''}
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

        {showScarcity ? (
          <View style={styles.scarcityOverlay}>
            <Badge
              label={
                dish.isSoldOutToday
                  ? t('discoverySoldOutToday')
                  : t('discoveryOnlyLeftToday').replace('{count}', String(dish.remainingToday))
              }
              variant={dish.isSoldOutToday ? 'error' : 'warning'}
              size="sm"
            />
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <View style={styles.nameWrap}>
            <Text style={styles.dishName} numberOfLines={1}>
              {primaryName}
            </Text>
            {secondaryName ? (
              <Text style={styles.secondaryName} numberOfLines={1}>
                {secondaryName}
              </Text>
            ) : null}
          </View>

          {hasTrustIcon ? (
            <TouchableOpacity
              onPress={(e) => {
                e?.stopPropagation?.();
                setShowTrustTooltip((prev) => !prev);
              }}
              style={styles.trustButton}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={trustTooltipText}
              {...(Platform.OS === 'web' ? ({ title: trustTooltipText } as any) : {})}
            >
              <Ionicons
                name={dish.kitchenVerified ? 'shield-checkmark' : 'checkmark-circle-outline'}
                size={16}
                color={colors.success}
              />
            </TouchableOpacity>
          ) : null}
        </View>

        {showTrustTooltip && hasTrustIcon ? (
          <View style={styles.tooltipBox}>
            <Text style={styles.tooltipText}>{trustTooltipText}</Text>
          </View>
        ) : null}

        <Text style={styles.price}>{formatMoney(dish.priceTzs)}</Text>

        <Text style={styles.placeLine} numberOfLines={1}>
          {placeLine}
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaText}>{etaText}</Text>
          </View>

          {dish.rating != null ? (
            <View style={styles.metaItem}>
              <Ionicons name="star" size={13} color={colors.warning} />
              <Text style={styles.metaText}>{dish.rating.toFixed(1)}</Text>
            </View>
          ) : (
            <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
          )}
        </View>
      </View>
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      width: 244,
      overflow: 'hidden',
    },
    imageWrap: {
      height: 118,
      width: '100%',
      backgroundColor: colors.primarySoft,
      position: 'relative',
    },
    imageFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    scarcityOverlay: {
      position: 'absolute',
      top: Spacing.xs + 2,
      left: Spacing.xs + 2,
    },
    body: {
      padding: Spacing.sm + 2,
      gap: Spacing.xxs + 1,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Spacing.xs,
    },
    nameWrap: {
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
    trustButton: {
      width: 24,
      height: 24,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tooltipBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: Spacing.xs + 2,
      paddingVertical: Spacing.xxs + 1,
    },
    tooltipText: {
      ...Typography.caption,
      color: colors.textPrimary,
    },
    price: {
      ...Typography.price,
      color: colors.primary,
      marginTop: 2,
    },
    placeLine: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      marginTop: Spacing.xxs,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    metaText: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
  });
