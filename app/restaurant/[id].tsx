import React, { Suspense, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('restaurant');

export async function generateStaticParams(): Promise<Array<{ id: string }>> {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  if (!url || !key) return [];
  if (appEnv === 'staging' && !url.includes('kjyclojgzeepxksjyzuq')) {
    throw new Error('Refusing non-staging Supabase URL in staging generateStaticParams');
  }
  try {
    const res = await fetch(
      `${url}/rest/v1/restaurants?select=id&is_active=eq.true&is_published=eq.true&order=created_at.asc&limit=500`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .map((r: any) => (r?.id ? { id: String(r.id) } : null))
      .filter((x): x is { id: string } => Boolean(x));
  } catch {
    return [];
  }
}
import { CustomerCartHost } from '../../components/cart/CustomerCartHost';
import { CategoryTabBar } from '../../components/restaurant-page/CategoryTabBar';
import { MenuDishRow } from '../../components/restaurant-page/MenuDishRow';
import { MostOrderedSection } from '../../components/restaurant-page/MostOrderedSection';
import { RestaurantAboutCard } from '../../components/restaurant-page/RestaurantAboutCard';
import {
  RESTAURANT_CART_BAR_HEIGHT,
  RestaurantBottomCartBar,
} from '../../components/restaurant-page/RestaurantBottomCartBar';
import { RestaurantCompactTopBar } from '../../components/restaurant-page/RestaurantCompactTopBar';
import { RestaurantDesktopCartPanel } from '../../components/restaurant-page/RestaurantDesktopCartPanel';
import { RestaurantErrorView } from '../../components/restaurant-page/RestaurantErrorView';
import { RestaurantFactsAndNotices } from '../../components/restaurant-page/RestaurantFactsAndNotices';
import { RestaurantHeadMeta } from '../../components/restaurant-page/RestaurantHeadMeta';
import { RestaurantHeroHeader } from '../../components/restaurant-page/RestaurantHeroHeader';
import { canAddDishFromRestaurant } from '../../components/restaurant-page/restaurantPageHelpers';
import { RestaurantReviewsCard } from '../../components/restaurant-page/RestaurantReviewsCard';
import { RestaurantSkeleton } from '../../components/restaurant-page/RestaurantSkeleton';
import { EmptyState, Icon } from '../../components/ui';
import { ConnectionNotice } from '../../components/ConnectionNotice';
import { SavedFirstStatusBar } from '../../components/ui/SavedFirstStatusBar';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useCart } from '../../context/CartContext';
import { useCartInteractionContext } from '../../context/CartInteractionContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useMloHubDB } from '../../context/DbContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useActiveBranchOffers } from '../../hooks/useActiveBranchOffers';
import { useRestaurantPage } from '../../hooks/useRestaurantPage';
import { shareRestaurantLink } from '../../lib/shareRestaurant';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { RestaurantPageDish } from '../../types/restaurantPage';
import { activeCategoryAt, jumpTargetY, tabPillScrollX } from '../../utils/menuScroll';

const ReservationModal = React.lazy(() =>
  import('../../components/ReservationModal').then((m) => ({ default: m.ReservationModal }))
);
const DESKTOP_MAX_WIDTH = 1200;

export default function RestaurantDetailScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t, language } = useLanguage();
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const { id, service: serviceParam, branchId } = useLocalSearchParams<{ id: string; service?: string; branchId?: string }>();
  const [service, setService] = useState<DiscoveryServiceMode>(serviceParam === 'PICKUP' ? 'PICKUP' : 'DELIVERY');
  const { favorites, toggleFavorite } = useMloHubDB();
  const { location: customerLocation, openLocationSelector } = useCustomerLocation();
  const { items, totalItems, subtotalTzs, setIsCartOpen, updateQuantity } = useCart();
  const { requestAddToCart, openDishSheet, isDishAddPending } = useCartInteractionContext();
  const pageQuery = useRestaurantPage({ restaurantId: id, latitude: customerLocation.latitude, longitude: customerLocation.longitude, service, branchId: branchId || undefined });
  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [showCompactBar, setShowCompactBar] = useState(false);

  const page = pageQuery.data;
  const offersMap = useActiveBranchOffers(page?.branch?.id ? [page.branch.id] : []);
  const offers = page?.branch?.id ? (offersMap[page.branch.id] ?? []) : [];

  const mostOrderedLabel = t('restPageMostOrderedTitle');
  const categoryNames = useMemo(() => {
    const names: string[] = [];
    if ((page?.mostOrdered?.length ?? 0) > 0) names.push(mostOrderedLabel);
    for (const cat of page?.categories ?? []) {
      const label = language === 'sw' && cat.nameSw ? cat.nameSw : cat.nameEn;
      if (label && label !== 'All' && !names.includes(label)) names.push(label);
    }
    return names;
  }, [page?.mostOrdered, page?.categories, language, mostOrderedLabel]);

  const [activeCategory, setActiveCategory] = useState('');
  const effectiveActiveCategory = activeCategory || categoryNames[0] || '';
  const scrollViewRef = useRef<ScrollView | null>(null);
  const tabScrollViewRef = useRef<ScrollView | null>(null);
  const menuContainerYRef = useRef<number>(0);
  const reviewsYRef = useRef<number>(0);
  const categoryRelativeOffsetsRef = useRef<Record<string, number>>({});
  const tabPillOffsetsRef = useRef<Record<string, { x: number; width: number }>>({});
  const isJumpingRef = useRef(false);
  const jumpTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleTabPress = (cat: string) => {
    setActiveCategory(cat);
    isJumpingRef.current = true;
    if (jumpTimeoutRef.current) clearTimeout(jumpTimeoutRef.current);
    jumpTimeoutRef.current = setTimeout(() => { isJumpingRef.current = false; }, 600);
    const targetY = jumpTargetY({ category: cat, menuContainerY: menuContainerYRef.current, categoryRelativeOffsets: categoryRelativeOffsetsRef.current, tabBarHeight: 52 });
    scrollViewRef.current?.scrollTo({ y: targetY, animated: true });
    tabScrollViewRef.current?.scrollTo({ x: tabPillScrollX({ activeCategory: cat, tabPillOffsets: tabPillOffsetsRef.current, paddingLeft: 24 }), animated: true });
  };

  const handleScroll = (e: any) => {
    const scrollY = e.nativeEvent?.contentOffset?.y ?? 0;
    const shouldCompact = !isDesktop && scrollY > 210;
    if (shouldCompact !== showCompactBar) setShowCompactBar(shouldCompact);
    if (isJumpingRef.current) return;
    const nextCat = activeCategoryAt({ scrollY, menuContainerY: menuContainerYRef.current, categoryRelativeOffsets: categoryRelativeOffsetsRef.current, categories: categoryNames, tabBarHeight: 52 });
    if (nextCat && nextCat !== effectiveActiveCategory) {
      setActiveCategory(nextCat);
      tabScrollViewRef.current?.scrollTo({ x: tabPillScrollX({ activeCategory: nextCat, tabPillOffsets: tabPillOffsetsRef.current, paddingLeft: 24 }), animated: true });
    }
  };

  const handleAddDish = (dish: RestaurantPageDish, sourceRef?: React.RefObject<View | null>) => {
    if (!page?.restaurant || !page?.branch?.id || isDishAddPending(dish.id)) return;
    const guard = { openNow: page.hours.openNow, isPaused: page.hours.isPaused, isAvailable: dish.isAvailable, isSoldOutToday: dish.isSoldOutToday, service, canDeliver: page.serviceFacts.canDeliver };
    if (!canAddDishFromRestaurant(guard).allowed) return;
    const displayName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
    const displayDesc = language === 'sw' && dish.descriptionSw ? dish.descriptionSw : dish.descriptionEn || '';
    void requestAddToCart({
      dishId: dish.id, dishName: displayName, dishNameSwahili: dish.nameSw, description: displayDesc,
      restaurantId: page.restaurant.id, restaurantName: page.restaurant.name, branchId: page.branch.id, branchName: page.branch.name || page.restaurant.name,
      priceTzs: dish.priceTzs, imageUrl: dish.photoUrl || undefined, restaurantGuard: guard,
    }, { sourceRef });
  };

  const handleOpenDishSheet = (dish: RestaurantPageDish) => {
    if (!page?.restaurant || !page?.branch?.id || isDishAddPending(dish.id)) return;
    const guard = { openNow: page.hours.openNow, isPaused: page.hours.isPaused, isAvailable: dish.isAvailable, isSoldOutToday: dish.isSoldOutToday, service, canDeliver: page.serviceFacts.canDeliver };
    if (!canAddDishFromRestaurant(guard).allowed) return;
    const displayName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
    const displayDesc = language === 'sw' && dish.descriptionSw ? dish.descriptionSw : dish.descriptionEn || '';
    void openDishSheet({
      dishId: dish.id, dishName: displayName, dishNameSwahili: dish.nameSw, description: displayDesc,
      restaurantId: page.restaurant.id, restaurantName: page.restaurant.name, branchId: page.branch.id, branchName: page.branch.name || page.restaurant.name,
      priceTzs: dish.priceTzs, imageUrl: dish.photoUrl || undefined, restaurantGuard: guard,
    });
  };

  const handleDeltaDish = (dishId: string, delta: number) => {
    const line = items.find((i) => i.dishId === dishId);
    if (!line) return;
    updateQuantity(line.cartLineId || line.dishId, line.quantity + delta);
  };

  const getQty = (dishId: string) => items.filter((i) => i.dishId === dishId).reduce((sum, i) => sum + i.quantity, 0);

  if (!id || id === '[id]' || pageQuery.isLoading) return (<>{Platform.OS !== 'web' ? <RestaurantHeadMeta restaurant={{ id: String(id || '1'), name: 'MloHub Restaurant' }} lang={language === 'sw' ? 'sw' : 'en'} /> : null}<RestaurantSkeleton /></>);
  if (pageQuery.error) return <RestaurantErrorView message={pageQuery.error} onRetry={pageQuery.reload} />;
  if (!page || page.status === 'NOT_FOUND') return <RestaurantErrorView message={t('restPageNotFoundTitle')} onRetry={pageQuery.reload} />;
  if (page.status === 'NOT_AVAILABLE' || !page.restaurant || !page.branch) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.centerEmpty}>
          <EmptyState title={t('restPageNotAvailableTitle')} message={t('restPageNotAvailableSub')} icon="store" actionTitle={t('restPageBack')} onAction={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const isFavorite = favorites.includes(page.restaurant.id);
  const canAddOrders = canAddDishFromRestaurant({ openNow: page.hours.openNow, isPaused: page.hours.isPaused, isAvailable: true, isSoldOutToday: false, service, canDeliver: page.serviceFacts.canDeliver }).allowed;
  const bottomPad = totalItems > 0 && !isDesktop ? RESTAURANT_CART_BAR_HEIGHT + Math.max(insets.bottom, Spacing.md) + Spacing.xl : Math.max(insets.bottom, Spacing.md) + Spacing.xl;

  const mainContent = (
    <View style={isDesktop ? styles.desktopLeft : undefined}>
      <ConnectionNotice scope="browsing" savedAt={pageQuery.cachedAt} onRetry={pageQuery.reload} />
      <SavedFirstStatusBar isRefreshing={pageQuery.isRevalidating} savedAt={pageQuery.cachedAt} />
      <RestaurantHeroHeader page={page} isFavorite={isFavorite} onBack={() => router.back()} onShare={() => void shareRestaurantLink({ id: page.restaurant!.id, name: page.restaurant!.name })} onToggleFavorite={() => toggleFavorite(page.restaurant!.id)} onOpenReserve={() => setIsReserveModalOpen(true)} />
      <RestaurantFactsAndNotices page={page} service={service} offers={offers} customerAreaName={customerLocation.serviceAreaName} onChangeService={setService} onPressReviews={() => scrollViewRef.current?.scrollTo({ y: reviewsYRef.current, animated: true })} onChangeAddress={openLocationSelector} />
      <View onLayout={(e) => { menuContainerYRef.current = e.nativeEvent.layout.y; }}>
        {categoryNames.length > 0 ? (
          <CategoryTabBar categories={categoryNames} activeCategory={effectiveActiveCategory} onSelectCategory={handleTabPress} tabScrollViewRef={tabScrollViewRef} onPillLayout={(c, l) => { tabPillOffsetsRef.current[c] = l; }} />
        ) : null}
        {(page.mostOrdered?.length ?? 0) > 0 ? (
          <View onLayout={(e) => { categoryRelativeOffsetsRef.current[mostOrderedLabel] = e.nativeEvent.layout.y; }}>
            <MostOrderedSection dishes={page.mostOrdered} canAdd={canAddOrders} getQty={getQty} onPressDish={handleOpenDishSheet} onAddDish={handleAddDish} onDeltaDish={handleDeltaDish} />
          </View>
        ) : null}
        {page.categories.map((cat) => {
          const catLabel = language === 'sw' && cat.nameSw ? cat.nameSw : cat.nameEn;
          return (
            <View key={cat.id} style={styles.catSection} onLayout={(e) => { categoryRelativeOffsetsRef.current[catLabel] = e.nativeEvent.layout.y; }}>
              <Text style={styles.catTitle}>{catLabel}</Text>
              <View style={isDesktop ? styles.desktopDishGrid : undefined}>
                {cat.dishes.map((dish) => (
                  <View key={dish.id} style={isDesktop ? styles.desktopDishCell : undefined}>
                    <MenuDishRow dish={dish} canAdd={canAddOrders} qty={getQty(dish.id)} onPress={handleOpenDishSheet} onAdd={handleAddDish} onDelta={handleDeltaDish} />
                  </View>
                ))}
              </View>
            </View>
          );
        })}
      </View>
      {page.customMealsEnabled ? (
        <TouchableOpacity style={styles.customRow} onPress={() => router.push({ pathname: '/(tabs)/custom', params: { restaurantId: page.restaurant!.id } })} accessibilityRole="button">
          <Icon name="sparkles" size={16} color={colors.primary} />
          <Text style={styles.customText}>{t('restPageCustomMealQuiet')}</Text>
        </TouchableOpacity>
      ) : null}
      <View onLayout={(e) => { reviewsYRef.current = e.nativeEvent.layout.y; }}>
        <RestaurantAboutCard page={page} onPressReviews={() => scrollViewRef.current?.scrollTo({ y: reviewsYRef.current, animated: true })} />
        <View style={styles.reviewsWrap}><RestaurantReviewsCard page={page} /></View>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <RestaurantHeadMeta restaurant={{ id: page.restaurant.id, name: page.restaurant.name, cuisine: page.restaurant.cuisine, area: page.restaurant.areaLabel, address: page.branch.address, coverImage: page.restaurant.coverImageUrl }} lang={language === 'sw' ? 'sw' : 'en'} />
      <RestaurantCompactTopBar visible={showCompactBar} name={page.restaurant.name} etaMin={service === 'PICKUP' ? page.serviceFacts.pickupEtaMin : page.serviceFacts.etaMin} etaMax={service === 'PICKUP' ? page.serviceFacts.pickupEtaMax : page.serviceFacts.etaMax} deliveryFeeFromTzs={page.serviceFacts.deliveryFeeFromTzs} isFavorite={isFavorite} onBack={() => router.back()} onToggleFavorite={() => toggleFavorite(page.restaurant!.id)} />
      <ScrollView ref={scrollViewRef} onScroll={handleScroll} scrollEventThrottle={100} contentContainerStyle={[{ paddingBottom: bottomPad }, isDesktop && styles.desktopOuter]}>
        {isDesktop ? (
          <View style={styles.desktopRow}>
            {mainContent}
            <View style={styles.desktopRight}>
              <RestaurantDesktopCartPanel branchId={page.branch.id} service={service} deliveryFeeFromTzs={page.serviceFacts.deliveryFeeFromTzs} onReviewOrder={() => setIsCartOpen(true)} />
            </View>
          </View>
        ) : mainContent}
      </ScrollView>
      {!isDesktop ? <RestaurantBottomCartBar itemCount={totalItems} subtotalTzs={subtotalTzs} onPress={() => setIsCartOpen(true)} /> : null}
      <CustomerCartHost hideFloatingButton bottomOffset={RESTAURANT_CART_BAR_HEIGHT} isVerifiedRestaurant={page.restaurant.isVerified} />
      {isReserveModalOpen ? <Suspense fallback={null}><ReservationModal visible={isReserveModalOpen} restaurant={page.restaurant as any} onClose={() => setIsReserveModalOpen(false)} /></Suspense> : null}
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.appBackground },
  centerEmpty: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
  desktopOuter: { maxWidth: DESKTOP_MAX_WIDTH, width: '100%', alignSelf: 'center', paddingHorizontal: Spacing.md, paddingTop: Spacing.md },
  desktopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.lg },
  desktopLeft: { flex: 1, maxWidth: 760, minWidth: 0 },
  desktopRight: { width: 360 },
  catSection: { marginTop: Spacing.lg },
  catTitle: { ...Typography.heading2, color: colors.textPrimary, fontWeight: '800', paddingHorizontal: Spacing.md, marginBottom: Spacing.xs },
  desktopDishGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  desktopDishCell: { width: '50%' },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md },
  customText: { ...Typography.bodySmall, color: colors.primary, fontWeight: '700' },
  reviewsWrap: { paddingHorizontal: Spacing.md, marginTop: Spacing.sm },
});
