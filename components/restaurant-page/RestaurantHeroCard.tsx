import React, { useMemo } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantPageData } from '../../types/restaurantPage';
import { getCuisineIcon } from '../discovery/cuisineIcon';
import { Badge, Button, FoodImage } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface RestaurantHeroCardProps {
  page: RestaurantPageData;
  onOpenReserve?: () => void;
}

export const RestaurantHeroCard: React.FC<RestaurantHeroCardProps> = ({
  page,
  onOpenReserve,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const restaurant = page.restaurant;
  if (!restaurant) return null;

  const cuisineIcon = getCuisineIcon(restaurant.cuisine);
  const subtitle = [restaurant.cuisine, restaurant.areaLabel].filter(Boolean).join(' · ');
  const showRating = page.reviews.average != null && page.reviews.count >= 3;

  return (
    <View style={styles.container}>
      <View style={styles.coverWrap}>
        {restaurant.coverImageUrl ? (
          <FoodImage
            source={restaurant.coverImageUrl}
            cardSource={restaurant.coverCardUrl || undefined}
            targetWidth={960}
            style={StyleSheet.absoluteFill}
            priority="high"
            isAboveFold
            alt={restaurant.name}
          />
        ) : (
          <View style={styles.coverFallback}>
            <View style={styles.coverIconCircle}>
              <Ionicons name={cuisineIcon} size={34} color={colors.onPrimary} />
            </View>
          </View>
        )}

        <View style={styles.badgeRow}>
          {restaurant.isNew ? <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" /> : null}
          {restaurant.kitchenVerified ? (
            <Badge label={t('discoveryBadgeVerifiedKitchen')} variant="success" size="sm" />
          ) : null}
        </View>
      </View>

      <View style={styles.identityBlock}>
        <View style={styles.titleRow}>
          {restaurant.logoUrl ? (
            <Image
              source={{ uri: restaurant.logoUrl }}
              style={styles.logo}
              resizeMode="cover"
              accessibilityLabel={restaurant.name}
            />
          ) : (
            <View style={styles.logoFallback}>
              <Ionicons name={cuisineIcon} size={22} color={colors.primary} />
            </View>
          )}

          <View style={styles.titleCol}>
            <Text style={styles.name} numberOfLines={2}>
              {restaurant.name}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.ratingCol}>
            {showRating ? (
              <View style={styles.ratingPill}>
                <Ionicons name="star" size={14} color={colors.warning} />
                <Text style={styles.ratingVal}>{page.reviews.average!.toFixed(1)}</Text>
                <Text style={styles.ratingCount}>({page.reviews.count})</Text>
              </View>
            ) : (
              <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
            )}
          </View>
        </View>

        {page.reservationsEnabled && onOpenReserve ? (
          <View style={styles.secondaryActionRow}>
            <Button
              title={t('restPageReserveTable')}
              variant="secondary"
              size="sm"
              onPress={onOpenReserve}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    coverWrap: {
      height: 176,
      width: '100%',
      backgroundColor: colors.primarySoft,
      position: 'relative',
    },
    coverFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    coverIconCircle: {
      width: 64,
      height: 64,
      borderRadius: Radii.full,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeRow: {
      position: 'absolute',
      top: Spacing.sm,
      left: Spacing.md,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    identityBlock: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.md,
      gap: Spacing.sm,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm + 2,
    },
    logo: {
      width: 48,
      height: 48,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    logoFallback: {
      width: 48,
      height: 48,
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
    name: {
      ...Typography.heading2,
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
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xxs + 2,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceMuted,
    },
    ratingVal: {
      ...Typography.labelLarge,
      color: colors.textPrimary,
    },
    ratingCount: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
    secondaryActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
  });
