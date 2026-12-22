import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryFeedItem } from '../../types/discoveryFeed';
import { formatTzs } from '../../utils/formatters';
import { Icon } from '../ui/Icon';
import { RestaurantResultCard } from './RestaurantResultCard';

export interface SearchMapViewProps {
  restaurants: DiscoveryFeedItem[];
  onPressRestaurant: (_restaurant: DiscoveryFeedItem) => void;
  isDesktop?: boolean;
}

export const SearchMapView: React.FC<SearchMapViewProps> = ({
  restaurants,
  onPressRestaurant,
  isDesktop = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const mappable = useMemo(
    () => restaurants.filter((r) => r.branchLat != null && r.branchLng != null),
    [restaurants]
  );

  const [selectedId, setSelectedId] = useState<string | null>(
    mappable[0]?.branchId || mappable[0]?.restaurantId || null
  );

  useEffect(() => {
    if (mappable.length > 0 && !mappable.some((r) => (r.branchId || r.restaurantId) === selectedId)) {
      setSelectedId(mappable[0].branchId || mappable[0].restaurantId);
    }
  }, [mappable, selectedId]);

  const selectedRestaurant =
    mappable.find((r) => (r.branchId || r.restaurantId) === selectedId) || mappable[0] || null;

  if (mappable.length === 0) {
    return (
      <View
        style={[
          styles.emptyCard,
          { backgroundColor: colors.cardElevated, borderColor: colors.border },
        ]}
      >
        <Icon name="pin" size={24} color={colors.textMuted} />
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          {t('searchMapNoPins')}
        </Text>
      </View>
    );
  }

  const lats = mappable.map((r) => r.branchLat as number);
  const lngs = mappable.map((r) => r.branchLng as number);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(0.01, maxLat - minLat);
  const lngSpan = Math.max(0.01, maxLng - minLng);

  const mapCanvas = (
    <View
      style={[
        styles.canvas,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border,
        },
      ]}
    >
      {mappable.map((rest) => {
        const key = rest.branchId || rest.restaurantId;
        const active = key === (selectedRestaurant?.branchId || selectedRestaurant?.restaurantId);
        const topPct = 14 + ((maxLat - (rest.branchLat as number)) / latSpan) * 68;
        const leftPct = 10 + (((rest.branchLng as number) - minLng) / lngSpan) * 72;
        const pillLabel =
          rest.minPriceTzs != null
            ? formatTzs(rest.minPriceTzs)
            : rest.restaurantName.slice(0, 14);

        return (
          <TouchableOpacity
            key={key}
            onPress={() => setSelectedId(key)}
            style={[
              styles.pinPill,
              {
                top: `${Math.min(82, Math.max(10, topPct))}%`,
                left: `${Math.min(78, Math.max(6, leftPct))}%`,
                backgroundColor: active ? colors.primary : colors.cardElevated,
                borderColor: active ? colors.primary : colors.border,
                zIndex: active ? 5 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text
              style={[
                styles.pinText,
                { color: active ? colors.textInverse : colors.textPrimary },
              ]}
              numberOfLines={1}
            >
              {pillLabel}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  if (isDesktop) {
    return (
      <View style={styles.splitRow}>
        <ScrollView style={styles.splitList} contentContainerStyle={styles.listStack}>
          {mappable.map((rest) => (
            <RestaurantResultCard
              key={rest.branchId || rest.restaurantId}
              restaurant={rest}
              onPress={onPressRestaurant}
            />
          ))}
        </ScrollView>
        <View style={styles.splitMap}>
          {mapCanvas}
          {selectedRestaurant ? (
            <RestaurantResultCard
              restaurant={selectedRestaurant}
              onPress={onPressRestaurant}
            />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.mobileWrap}>
      {mapCanvas}
      {selectedRestaurant ? (
        <View style={styles.selectedWrap}>
          <RestaurantResultCard restaurant={selectedRestaurant} onPress={onPressRestaurant} />
          <TouchableOpacity
            onPress={() => onPressRestaurant(selectedRestaurant)}
            style={[styles.openBtn, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
          >
            <Text style={[styles.openBtnText, { color: colors.textInverse }]}>
              {t('searchMapOpenRestaurant')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  emptyCard: {
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyText: {
    ...Typography.body,
    textAlign: 'center',
  },
  mobileWrap: {
    gap: Spacing.md,
  },
  canvas: {
    height: 300,
    borderRadius: Radii.lg,
    borderWidth: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  pinPill: {
    position: 'absolute',
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
  },
  pinText: {
    ...Typography.caption,
  },
  selectedWrap: {
    gap: Spacing.sm,
  },
  openBtn: {
    borderRadius: Radii.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  openBtnText: {
    ...Typography.label,
  },
  splitRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    alignItems: 'flex-start',
  },
  splitList: {
    flex: 1,
    maxHeight: 520,
  },
  listStack: {
    gap: Spacing.sm,
  },
  splitMap: {
    flex: 1,
    gap: Spacing.sm,
  },
});
