import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActiveBranchOffer, DiscoveryFeedItem } from '../../types/discoveryFeed';
import { DiscoveryFeedRepository } from '../../repositories/discoveryFeed.repository';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { pickLocalized } from '../../i18n/translate';
import { SectionHeader } from '../ui/SectionHeader';
import { FoodImage } from '../ui/FoodImage';

interface OffersNearYouRowProps {
  restaurants: DiscoveryFeedItem[];
  offersByBranch: Record<string, ActiveBranchOffer[]>;
  onSelectRestaurant: (restaurantId: string, branchId: string) => void;
}

export const OffersNearYouRow: React.FC<OffersNearYouRowProps> = ({
  restaurants,
  offersByBranch,
  onSelectRestaurant,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trackedRef = useRef(false);

  useEffect(() => {
    if (restaurants.length > 0 && !trackedRef.current) {
      trackedRef.current = true;
      void DiscoveryFeedRepository.trackRailEvent({
        stage: 'RAIL_IMPRESSION',
        railName: 'offers_near_you',
      });
    }
  }, [restaurants.length]);

  if (restaurants.length === 0) return null;

  const title = pickLocalized(language, 'Offers near you', 'Ofa karibu nawe');
  const subtitle = pickLocalized(language, 'Live savings from nearby kitchens', 'Punguzo la sasa kutoka migahawa ya karibu');

  return (
    <View style={styles.section}>
      <SectionHeader title={title} subtitle={subtitle} style={styles.header} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {restaurants.map((rest) => {
          const offer = (offersByBranch[rest.branchId] || [])[0] || null;
          const offerLabel = offer ? pickLocalized(language, offer.labelEn, offer.labelSw) : null;
          return (
            <TouchableOpacity
              key={`offer-${rest.branchId}`}
              activeOpacity={0.85}
              onPress={() => {
                void DiscoveryFeedRepository.trackRailEvent({
                  stage: 'RAIL_TAP',
                  railName: 'offers_near_you',
                  restaurantId: rest.restaurantId,
                  branchId: rest.branchId,
                });
                onSelectRestaurant(rest.restaurantId, rest.branchId);
              }}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.imageWrap}>
                <FoodImage
                  source={rest.coverCardUrl || rest.coverImageUrl || rest.logoUrl}
                  style={styles.image}
                  contentFit="cover"
                />
                {offerLabel ? (
                  <View style={[styles.offerBadge, { backgroundColor: colors.primary }]}>
                    <Ionicons name="pricetag" size={11} color={colors.onPrimary} />
                    <Text style={[styles.offerText, { color: colors.onPrimary }]} numberOfLines={1}>
                      {offerLabel}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.body}>
                <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
                  {rest.restaurantName}
                </Text>
                <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                  {rest.areaLabel || rest.cuisine}
                </Text>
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
      width: 210,
      borderRadius: Radii.md,
      borderWidth: 1,
      overflow: 'hidden',
    },
    imageWrap: { width: '100%', height: 112, position: 'relative' },
    image: { width: '100%', height: '100%' },
    offerBadge: {
      position: 'absolute',
      left: 8,
      bottom: 8,
      right: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.sm,
    },
    offerText: { ...Typography.caption, fontWeight: '700', flexShrink: 1 },
    body: { padding: Spacing.xs + 2, gap: 2 },
    name: { ...Typography.labelLarge },
    meta: { ...Typography.caption },
  });
