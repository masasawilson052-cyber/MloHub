import { useThemedStyles } from '../hooks/useThemedStyles';
import { Typography } from '../theme/typography';
import React, { useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, Radii, Shadows } from '../constants/theme';
import { DishDiscoveryResult } from '../types/discovery';
import { formatTzs, formatDistance, formatFreshnessBadge } from '../utils/formatters';
import { useCart } from '../context/CartContext';
import { useCartInteraction } from '../hooks/useCartInteraction';
import { CustomerCartHost } from '../components/cart/CustomerCartHost';
import { CustomerProviders } from '../components/providers/CustomerProviders';
import { FreshnessBadge } from '../components/ui/FreshnessBadge';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';

import { useTheme } from '../context/ThemeContext';
import { ThemeColors, lightColors } from '../theme/palettes';

import { translate } from '../i18n/translate';
function CompareScreenInner() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const params = useLocalSearchParams<{ dishes?: string }>();
  const { width } = useWindowDimensions();
  const { items } = useCart();
  const { requestAddToCart, isDishAddPending } = useCartInteraction();
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const dishImageRefs = useRef<Record<string, React.RefObject<View | null>>>({});

  const getCompareImageRef = (dishId: string): React.RefObject<View | null> => {
    if (!dishImageRefs.current[dishId]) {
      dishImageRefs.current[dishId] = React.createRef<View | null>();
    }
    return dishImageRefs.current[dishId];
  };

  let dishes: DishDiscoveryResult[] = [];
  try {
    if (params.dishes) {
      dishes = JSON.parse(params.dishes);
    }
  } catch {
    dishes = [];
  }

  // Calculate Best-in-Class Metrics
  const bestMetrics = useMemo(() => {
    if (dishes.length === 0) return { minPrice: 0, minDistance: 0, maxRating: 0 };
    const minPrice = Math.min(...dishes.map((d) => d.priceTzs));
    const validDistances = dishes.map((d) => d.distanceKm).filter((dist): dist is number => dist != null);
    const minDistance = validDistances.length > 0 ? Math.min(...validDistances) : 0;
    const maxRating = Math.max(...dishes.map((d) => d.restaurantRating));
    return { minPrice, minDistance, maxRating };
  }, [dishes]);

  const handleOpenRestaurant = (dish: DishDiscoveryResult) => {
    router.push({
      pathname: '/restaurant/[id]',
      params: {
        id: dish.restaurantId,
        highlightDishId: dish.menuItemId,
      },
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{translate("common.ui.dishQualityPriceComparison")}</Text>
        <View style={{ width: 40 }} />
      </View>

      {dishes.length === 0 ? (
        <EmptyState
          title="No dishes selected"
          message="Tap '+ Compare' on any 2–4 dishes in search results to compare prices, distance, ratings, and kitchen freshness side-by-side."
          icon="git-compare-outline"
          actionTitle="Browse Dishes"
          onAction={() => router.push('/(tabs)/explore')}
          style={styles.emptyContainer}
        />
      ) : (
        <ScrollView style={styles.scrollContainer} contentContainerStyle={styles.scrollContent}>
          <View style={styles.introHeader}>
            <Text style={styles.subtitle}>{translate("common.ui.comparing")}{' '}{dishes.length}{' '}{translate("common.ui.candidateOptionsSideBySide")}</Text>
            <Text style={styles.noteText}>{translate("common.ui.allPricesAndFreshnessTimestamps")}</Text>
          </View>

          {/* Horizontal Comparison Columns */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.columnsContainer}>
            {dishes.map((dish) => {
              const dishCartQuantity = items
                .filter((i) => i.dishId === dish.menuItemId)
                .reduce((sum, i) => sum + i.quantity, 0);
              const inCart = dishCartQuantity > 0;
              const isBestPrice = dish.priceTzs === bestMetrics.minPrice;
              const isNearest = dish.distanceKm === bestMetrics.minDistance;
              const isTopRated = dish.restaurantRating === bestMetrics.maxRating;
              const hasRealImg = Boolean(dish.imageUrl && !brokenImages[dish.menuItemId]);
              const imageRef = getCompareImageRef(dish.menuItemId);

              return (
                <View key={dish.menuItemId} style={styles.columnCard}>
                  {/* Dish Image */}
                  <View style={styles.imageBox}>
                    {hasRealImg ? (
                      <View ref={imageRef} collapsable={false} style={styles.dishImg}>
                        <Image
                          source={{ uri: dish.imageUrl }}
                          style={styles.dishImg}
                          resizeMode="cover"
                          onError={() =>
                            setBrokenImages((prev) => ({
                              ...prev,
                              [dish.menuItemId]: true,
                            }))
                          }
                        />
                      </View>
                    ) : (
                      <View style={styles.imgPlaceholder}>
                        <Text style={styles.imgPlaceholderText}></Text>
                      </View>
                    )}

                    {/* Best-in-Class Pill */}
                    {isBestPrice ? (
                      <View style={styles.bestPriceBadge}>
                        <Text style={styles.bestBadgeText}>{translate("common.ui.bestPrice")}</Text>
                      </View>
                    ) : isNearest ? (
                      <View style={styles.nearestBadge}>
                        <Text style={styles.bestBadgeText}>{translate("common.ui.closest")}</Text>
                      </View>
                    ) : isTopRated ? (
                      <View style={styles.topRatedBadge}>
                        <Text style={styles.bestBadgeText}>{translate("common.ui.topRated")}</Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Dish Name */}
                  <Text style={styles.dishName} numberOfLines={2}>
                    {dish.dishName}
                  </Text>
                  {dish.dishNameSw && dish.dishNameSw !== dish.dishName ? (
                    <Text style={styles.dishNameSw} numberOfLines={1}>
                      {dish.dishNameSw}
                    </Text>
                  ) : null}

                  {/* Restaurant & Neighborhood */}
                  <Text style={styles.restaurantName} numberOfLines={1}>
                    {dish.restaurantName}
                  </Text>
                  <Text style={styles.neighborhood} numberOfLines={1}>
                     {dish.neighborhood}
                  </Text>

                  {/* Comparison Metrics Table */}
                  <View style={styles.metricsTable}>
                    {/* Price Row */}
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>{translate("common.ui.price")}</Text>
                      <Text style={[styles.priceValue, isBestPrice && styles.priceValueHighlight]}>
                        {formatTzs(dish.priceTzs)}
                      </Text>
                    </View>

                    {/* Distance Row */}
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>{translate("common.ui.distance")}</Text>
                      <Text style={[styles.metricValue, isNearest && styles.metricValueHighlight]}>
                        {formatDistance(dish.distanceKm)}
                      </Text>
                    </View>

                    {/* Rating Row */}
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>{translate("common.ui.rating")}</Text>
                      <Text style={[styles.metricValue, isTopRated && styles.metricValueHighlight]}>
                        <Ionicons name="star" size={12} color={colors.warning} /> {dish.restaurantRating.toFixed(1)} ({dish.reviewCount})
                      </Text>
                    </View>

                    {/* Availability Row */}
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>{translate("common.ui.availability")}</Text>
                      <Text style={[styles.metricValue, { color: dish.isAvailable ? colors.success : colors.error }]}>
                        {dish.isAvailable ? translate('compare.inStock') : translate('compare.soldOut')}
                      </Text>
                    </View>

                    {/* Freshness Row */}
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>{translate("common.ui.freshness")}</Text>
                      <FreshnessBadge tier={dish.freshnessTier} label={dish.freshnessLabel} size="sm" />
                    </View>
                  </View>

                  {/* Add to Cart CTA */}
                  <TouchableOpacity
                    style={[
                      styles.addBtn,
                      inCart && styles.addBtnInCart,
                      isDishAddPending(dish.menuItemId) && { opacity: 0.65 },
                    ]}
                    disabled={isDishAddPending(dish.menuItemId)}
                    onPress={() => {
                      if (isDishAddPending(dish.menuItemId)) return;
                      void requestAddToCart(
                        {
                          dishId: dish.menuItemId,
                          dishName: dish.dishName,
                          dishNameSwahili: dish.dishNameSw,
                          description: dish.description,
                          restaurantId: dish.restaurantId,
                          restaurantName: dish.restaurantName,
                          branchId: dish.branchId,
                          branchName: dish.branchName,
                          priceTzs: dish.priceTzs,
                          imageUrl: hasRealImg ? dish.imageUrl : undefined,
                        },
                        {
                          sourceRef: imageRef,
                        }
                      );
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.addBtnText, inCart && styles.addBtnTextInCart]}>
                      {isDishAddPending(dish.menuItemId)
                        ? 'Adding...'
                        : inCart
                        ? translate('compare.inOrder', undefined, { count: dishCartQuantity })
                        : '+ Add to Order'}
                    </Text>
                  </TouchableOpacity>

                  {/* View in Restaurant Link */}
                  <TouchableOpacity
                    style={styles.viewRestBtn}
                    onPress={() => handleOpenRestaurant(dish)}
                  >
                    <Text style={styles.viewRestBtnText}>{translate("common.ui.viewFullMenu")}</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </ScrollView>
        </ScrollView>
      )}

      {/* Unified Customer Cart Host */}
      <CustomerCartHost showWhenEmpty={true} />
    </SafeAreaView>
  );
}

export default function CompareScreen() {
  return (
    <CustomerProviders>
      <CompareScreenInner />
    </CustomerProviders>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.card,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceInteractive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptyContainer: {
    marginTop: 60,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: 100,
  },
  introHeader: {
    marginBottom: Spacing.md,
  },
  subtitle: {
    fontSize: Typography.body.fontSize,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  noteText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  columnsContainer: {
    flexDirection: 'row',
    paddingBottom: Spacing.lg,
  },
  columnCard: {
    width: 260,
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: Spacing.md,
    marginRight: Spacing.md,
    ...Shadows.sm,
  },
  imageBox: {
    height: 130,
    borderRadius: Radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceInteractive,
    marginBottom: Spacing.sm,
    position: 'relative',
  },
  dishImg: {
    width: '100%',
    height: '100%',
  },
  imgPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imgPlaceholderText: {
    fontSize: Typography.display.fontSize,
  },
  bestPriceBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: colors.success,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  nearestBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: colors.info,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  topRatedBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: colors.warning,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  bestBadgeText: {
    color: colors.onPrimary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
  },
  dishName: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    minHeight: 40,
  },
  dishNameSw: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 1,
    marginBottom: 4,
  },
  restaurantName: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.primary,
  },
  neighborhood: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    marginBottom: Spacing.sm,
  },
  metricsTable: {
    backgroundColor: colors.surfaceInteractive,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  metricLabel: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  metricValue: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  metricValueHighlight: {
    color: colors.primary,
    fontWeight: '700',
  },
  priceValue: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    color: colors.primary,
  },
  priceValueHighlight: {
    color: colors.success,
  },
  addBtn: {
    backgroundColor: colors.primary,
    borderRadius: Radii.md,
    paddingVertical: 10,
    alignItems: 'center',
    marginBottom: 6,
  },
  addBtnInCart: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  addBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  addBtnTextInCart: {
    color: colors.primary,
  },
  viewRestBtn: {
    paddingVertical: 6,
    alignItems: 'center',
  },
  viewRestBtnText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
