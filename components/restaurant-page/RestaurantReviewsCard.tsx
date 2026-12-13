import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantPageData } from '../../types/restaurantPage';
import { Card, Badge, Button } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface RestaurantReviewsCardProps {
  page: RestaurantPageData;
}

export const RestaurantReviewsCard: React.FC<RestaurantReviewsCardProps> = ({ page }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [expanded, setExpanded] = useState(false);

  const { average, count, recent } = page.reviews;
  const showRating = average != null && count >= 3;
  const visibleReviews = expanded ? recent : recent.slice(0, 3);

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.summaryLeft}>
          <Text style={styles.title}>{t('restPageReviewsTitle')}</Text>
          {showRating ? (
            <View style={styles.ratingRow}>
              <Ionicons name="star" size={16} color={colors.warning} />
              <Text style={styles.avgText}>{average!.toFixed(1)}</Text>
              <Text style={styles.countText}>
                {t('discoveryReviewsCount').replace('{count}', String(count))}
              </Text>
            </View>
          ) : (
            <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
          )}
        </View>

        {count > 3 ? (
          <Button
            title={t('restPageReviewsSeeAll')}
            variant="ghost"
            size="sm"
            onPress={() => setExpanded((v) => !v)}
          />
        ) : null}
      </View>

      {visibleReviews.length === 0 ? (
        <Text style={styles.emptyText}>{t('restPageReviewsEmpty')}</Text>
      ) : (
        <View style={styles.list}>
          {visibleReviews.map((rev) => (
            <View key={rev.id} style={styles.reviewItem}>
              <View style={styles.reviewTop}>
                <Text style={styles.author}>{rev.authorName}</Text>
                <View style={styles.starPill}>
                  <Ionicons name="star" size={12} color={colors.warning} />
                  <Text style={styles.starVal}>{rev.rating.toFixed(1)}</Text>
                </View>
              </View>
              {rev.comment ? <Text style={styles.comment}>{rev.comment}</Text> : null}
            </View>
          ))}
        </View>
      )}
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: Spacing.md,
      marginTop: Spacing.md,
      gap: Spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    summaryLeft: {
      gap: Spacing.xs,
    },
    title: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    avgText: {
      ...Typography.labelLarge,
      color: colors.textPrimary,
    },
    countText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    emptyText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    list: {
      gap: Spacing.sm,
    },
    reviewItem: {
      paddingTop: Spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: Spacing.xxs + 1,
    },
    reviewTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    author: {
      ...Typography.labelLarge,
      color: colors.textPrimary,
    },
    starPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: Spacing.xs + 2,
      paddingVertical: 2,
      borderRadius: Radii.full,
    },
    starVal: {
      ...Typography.labelSmall,
      color: colors.textPrimary,
    },
    comment: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
  });
