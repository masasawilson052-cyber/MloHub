import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HomePopularDish } from '../../types/discoveryFeed';
import { formatDistanceLabel } from '../../repositories/discoveryFeed.repository';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { FoodImage } from '../ui/FoodImage';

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

  const dishName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
  const distanceText = formatDistanceLabel(dish.distanceM);
  const etaText = t('discoveryEtaWindow')
    .replace('{min}', String(dish.etaMin))
    .replace('{max}', String(dish.etaMax));

  return (
    <Card variant="elevated" padding="none" onPress={onPress} style={styles.card}>
      <View style={styles.row}>
        <View style={styles.imageWrap}>
          {dish.photoUrl || dish.photoCardUrl ? (
            <FoodImage
              source={dish.photoUrl || dish.photoCardUrl || ''}
              cardSource={dish.photoCardUrl || undefined}
              targetWidth={280}
              style={StyleSheet.absoluteFill}
              priority={priority}
              isAboveFold={isAboveFold}
              alt={dishName}
            />
          ) : (
            <View style={styles.imageFallback}>
              <Ionicons name="restaurant-outline" size={24} color={colors.textMuted} />
            </View>
          )}
        </View>

        <View style={styles.body}>
          <View style={styles.topLine}>
            <Text style={styles.dishName} numberOfLines={1}>
              {dishName}
            </Text>
            <Text style={styles.price}>TZS {dish.priceTzs.toLocaleString()}</Text>
          </View>

          <Text style={styles.restLine} numberOfLines={1}>
            {[dish.restaurantName, dish.areaLabel].filter(Boolean).join(' • ')}
          </Text>

          <View style={styles.metaRow}>
            {distanceText ? (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={13} color={colors.textSecondary} />
                <Text style={styles.metaText}>{distanceText}</Text>
              </View>
            ) : null}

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

            {dish.kitchenVerified ? (
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.success} />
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
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
    },
    imageWrap: {
      width: 96,
      minHeight: 96,
      backgroundColor: colors.surfaceMuted,
      position: 'relative',
    },
    imageFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceMuted,
    },
    body: {
      flex: 1,
      padding: Spacing.sm + 2,
      justifyContent: 'space-between',
      gap: Spacing.xxs + 2,
    },
    topLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: Spacing.xs,
    },
    dishName: {
      ...Typography.heading3,
      color: colors.textPrimary,
      flex: 1,
    },
    price: {
      ...Typography.labelLarge,
      color: colors.primary,
    },
    restLine: {
      ...Typography.bodySmall,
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
    },
    metaText: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
  });
