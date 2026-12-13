import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { DiscoveryFeedItem } from '../../types/discoveryFeed';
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
import { SectionHeader } from '../ui/SectionHeader';
import { FoodImage } from '../ui/FoodImage';
import { formatNumber } from '../../utils/format';

interface Props {
  restaurants: DiscoveryFeedItem[];
}

export const NewNearYouRow: React.FC<Props> = ({ restaurants }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const router = useRouter();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!restaurants || restaurants.length === 0) return null;

  return (
    <View style={styles.wrapper}>
      <SectionHeader
        title={t('discoveryNewNearYouTitle')}
        style={styles.sectionHeader}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowContent}
      >
        {restaurants.map((r) => {
          const distanceText = formatDistanceLabel(r.distanceM);
          const etaText = t('discoveryEtaWindow')
            .replace('{min}', String(r.etaMin))
            .replace('{max}', String(r.etaMax));

          return (
            <Card
              key={r.branchId || r.restaurantId}
              variant="elevated"
              padding="none"
              style={styles.card}
              onPress={() => router.push(`/restaurant/${r.restaurantId}` as any)}
            >
              <View style={styles.imageWrap}>
                {r.coverImageUrl ? (
                  <FoodImage
                    source={r.coverImageUrl}
                    cardSource={r.coverCardUrl || undefined}
                    targetWidth={400}
                    style={StyleSheet.absoluteFill}
                    alt={r.restaurantName}
                  />
                ) : (
                  <View style={styles.fallbackIcon}>
                    <Ionicons name={getCuisineIcon(r.cuisine)} size={28} color={colors.primary} />
                  </View>
                )}

                <View style={styles.badgeTopLeft}>
                  <Badge label={t('discoveryBadgeNew')} variant="info" size="sm" />
                </View>

                {distanceText ? (
                  <View style={styles.distPill}>
                    <Ionicons name="location-outline" size={11} color={colors.textPrimary} />
                    <Text style={styles.distPillText}>{distanceText}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.body}>
                <Text style={styles.name} numberOfLines={1}>
                  {r.restaurantName}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {[r.cuisine, r.areaLabel].filter(Boolean).join(' • ')}
                </Text>
                <View style={styles.footer}>
                  <View style={styles.metaItem}>
                    <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
                    <Text style={styles.prep}>{etaText}</Text>
                  </View>
                  {r.minPriceTzs != null && r.minPriceTzs > 0 ? (
                    <Text style={styles.price}>
                      {t('discoveryMealsFrom').replace('{amount}', formatNumber(r.minPriceTzs))}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: {
      marginBottom: Spacing.xl,
    },
    sectionHeader: {
      paddingHorizontal: 0,
    },
    rowContent: {
      gap: Spacing.sm + 4,
      paddingRight: Spacing.sm,
    },
    card: {
      width: 232,
      overflow: 'hidden',
    },
    imageWrap: {
      height: 112,
      width: '100%',
      backgroundColor: colors.surfaceMuted,
      position: 'relative',
    },
    fallbackIcon: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    badgeTopLeft: {
      position: 'absolute',
      top: Spacing.xs + 2,
      left: Spacing.xs + 2,
    },
    distPill: {
      position: 'absolute',
      bottom: Spacing.xs + 2,
      right: Spacing.xs + 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: Spacing.xs + 2,
      paddingVertical: 2,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    distPillText: {
      ...Typography.labelSmall,
      color: colors.textPrimary,
    },
    body: {
      padding: Spacing.sm + 2,
      gap: Spacing.xxs + 2,
    },
    name: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    meta: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    footer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: Spacing.xxs,
      gap: Spacing.xs,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    prep: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
    price: {
      ...Typography.labelLarge,
      color: colors.primary,
    },
  });
