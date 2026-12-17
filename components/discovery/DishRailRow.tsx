import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActiveBranchOffer, HomePopularDish } from '../../types/discoveryFeed';
import { DiscoveryFeedRepository } from '../../repositories/discoveryFeed.repository';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { pickLocalized } from '../../i18n/translate';
import { SectionHeader } from '../ui/SectionHeader';
import { FoodImage } from '../ui/FoodImage';

interface DishRailRowProps {
  railName: string;
  title: string;
  subtitle?: string;
  dishes: HomePopularDish[];
  offersByBranch: Record<string, ActiveBranchOffer[]>;
  onSelectDish: (dish: HomePopularDish) => void;
}

export const DishRailRow: React.FC<DishRailRowProps> = ({
  railName,
  title,
  subtitle,
  dishes,
  offersByBranch,
  onSelectDish,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trackedRef = useRef(false);

  useEffect(() => {
    if (dishes.length > 0 && !trackedRef.current) {
      trackedRef.current = true;
      void DiscoveryFeedRepository.trackRailEvent({
        stage: 'RAIL_IMPRESSION',
        railName,
      });
    }
  }, [dishes.length, railName]);

  if (dishes.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader title={title} subtitle={subtitle} style={styles.header} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {dishes.map((dish) => {
          const branchOffers = offersByBranch[dish.branchId] || [];
          const dishDeal = branchOffers.find(
            (o) => o.kind === 'DISH_DEAL' && o.menuItemId === dish.menuItemId && o.dealPriceTzs != null,
          );
          const displayOffer = dishDeal || branchOffers[0] || null;
          const offerLabel = displayOffer
            ? pickLocalized(language, displayOffer.labelEn, displayOffer.labelSw)
            : null;
          const dishName = pickLocalized(language, dish.nameEn, dish.nameSw || dish.nameEn);

          return (
            <TouchableOpacity
              key={`${railName}-${dish.branchId}-${dish.menuItemId}`}
              activeOpacity={0.85}
              onPress={() => {
                void DiscoveryFeedRepository.trackRailEvent({
                  stage: 'RAIL_TAP',
                  railName,
                  restaurantId: dish.restaurantId,
                  branchId: dish.branchId,
                  menuItemId: dish.menuItemId,
                });
                onSelectDish(dish);
              }}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.imageWrap}>
                <FoodImage
                  source={dish.photoCardUrl || dish.photoUrl}
                  style={styles.image}
                  contentFit="cover"
                />
                {offerLabel ? (
                  <View style={[styles.offerBadge, { backgroundColor: colors.primary }]}>
                    <Ionicons name="pricetag" size={10} color={colors.onPrimary} />
                    <Text style={[styles.offerText, { color: colors.onPrimary }]} numberOfLines={1}>
                      {offerLabel}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.body}>
                <Text style={[styles.dishName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {dishName}
                </Text>
                <Text style={[styles.restName, { color: colors.textSecondary }]} numberOfLines={1}>
                  {dish.restaurantName}
                </Text>
                <View style={styles.priceRow}>
                  {dishDeal && dishDeal.originalPriceTzs != null && dishDeal.dealPriceTzs != null ? (
                    <>
                      <Text style={[styles.price, { color: colors.primary }]}>
                        {formatTzs(dishDeal.dealPriceTzs)}
                      </Text>
                      <Text style={[styles.wasPrice, { color: colors.textMuted }]}>
                        {formatTzs(dishDeal.originalPriceTzs)}
                      </Text>
                    </>
                  ) : (
                    <Text style={[styles.price, { color: colors.textPrimary }]}>
                      {formatTzs(dish.priceTzs)}
                    </Text>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: { marginTop: Spacing.sm },
    header: { paddingHorizontal: 0, marginBottom: Spacing.xs },
    row: { gap: Spacing.sm, paddingRight: Spacing.md },
    card: {
      width: 168,
      borderRadius: Radii.md,
      borderWidth: 1,
      overflow: 'hidden',
    },
    imageWrap: { width: '100%', height: 104, position: 'relative' },
    image: { width: '100%', height: '100%' },
    offerBadge: {
      position: 'absolute',
      left: 6,
      bottom: 6,
      right: 6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 6,
      paddingVertical: 3,
      borderRadius: Radii.sm,
    },
    offerText: { ...Typography.caption, fontWeight: '700', flexShrink: 1 },
    body: { padding: Spacing.xs + 2, gap: 2 },
    dishName: { ...Typography.labelLarge },
    restName: { ...Typography.caption },
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
    price: { ...Typography.labelLarge, fontWeight: '700' },
    wasPrice: { ...Typography.caption, textDecorationLine: 'line-through' },
  });
