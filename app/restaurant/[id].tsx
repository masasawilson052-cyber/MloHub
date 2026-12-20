import React, { useState, useMemo, useRef, Suspense } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useLanguage } from '../../context/LanguageContext';
import { serverNow } from '../../utils/eatTime';
import { useMloHubDB } from '../../context/DbContext';
import { useCart } from '../../context/CartContext';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useRestaurantPage } from '../../hooks/useRestaurantPage';
import { useTheme } from '../../context/ThemeContext';
import { CustomerCartHost } from '../../components/cart/CustomerCartHost';
import { RestaurantHeadMeta } from '../../components/restaurant-page/RestaurantHeadMeta';
const ReservationModal = React.lazy(() =>
  import('../../components/ReservationModal').then((m) => ({ default: m.ReservationModal }))
);
import { RestaurantSkeleton } from '../../components/restaurant-page/RestaurantSkeleton';
import { RestaurantErrorView } from '../../components/restaurant-page/RestaurantErrorView';
import { CategoryTabBar } from '../../components/restaurant-page/CategoryTabBar';
import { RestaurantHeroCard } from '../../components/restaurant-page/RestaurantHeroCard';
import { RestaurantInfoCard } from '../../components/restaurant-page/RestaurantInfoCard';
import { RestaurantStampBanner } from '../../components/customer/RestaurantStampBanner';
import { RestaurantMenuList } from '../../components/restaurant-page/RestaurantMenuList';
import {
  RestaurantBottomCartBar,
  RESTAURANT_CART_BAR_HEIGHT,
} from '../../components/restaurant-page/RestaurantBottomCartBar';
import { RestaurantLocationCard } from '../../components/restaurant-page/RestaurantLocationCard';
import { RestaurantReviewsCard } from '../../components/restaurant-page/RestaurantReviewsCard';
import { RestaurantDesktopCartPanel } from '../../components/restaurant-page/RestaurantDesktopCartPanel';
import { Banner, EmptyState } from '../../components/ui';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { RestaurantPageDish } from '../../types/restaurantPage';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { jumpTargetY, activeCategoryAt, tabPillScrollX } from '../../utils/menuScroll';
import { shareRestaurantLink } from '../../lib/shareRestaurant';

const DESKTOP_GRID_BREAKPOINT = 1024;
const DESKTOP_MAX_WIDTH = 1200;

export default function RestaurantDetailScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { t, language } = useLanguage();
  const { width } = useWindowDimensions();
  const isTwoCol = width >= DESKTOP_GRID_BREAKPOINT;
  const insets = useSafeAreaInsets();
  const { id, service: serviceParam, branchId } = useLocalSearchParams<{ id: string; service?: string; branchId?: string }>();
  const service: DiscoveryServiceMode = serviceParam === 'PICKUP' ? 'PICKUP' : 'DELIVERY';
  const { favorites, toggleFavorite } = useMloHubDB();
  const { location: customerLocation } = useCustomerLocation();
  const { items, totalItems, subtotalTzs, setIsCartOpen } = useCart();
  const { requestAddToCart, isDishAddPending } = useCartInteraction();
  const pageQuery = useRestaurantPage({ restaurantId: id, latitude: customerLocation.latitude, longitude: customerLocation.longitude, service, branchId: branchId || undefined });
  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');

  const scrollViewRef = useRef<ScrollView | null>(null);
  const tabScrollViewRef = useRef<ScrollView | null>(null);
  const menuContainerYRef = useRef<number>(0);
  const categoryRelativeOffsetsRef = useRef<Record<string, number>>({});
  const tabPillOffsetsRef = useRef<Record<string, { x: number; width: number }>>({});
  const isJumpingRef = useRef<boolean>(false);
  const jumpTimeoutRef = useRef<any>(null);

  const page = pageQuery.data;

  const categoryNames = useMemo(() => {
    const names = ['All'];
    for (const cat of page?.categories ?? []) {
      const label = language === 'sw' && cat.nameSw ? cat.nameSw : cat.nameEn;
      if (label && !names.includes(label)) names.push(label);
    }
    return names;
  }, [page?.categories, language]);

  const handleTabPress = (cat: string) => {
    setActiveCategory(cat);
    isJumpingRef.current = true;
    if (jumpTimeoutRef.current) clearTimeout(jumpTimeoutRef.current);
    jumpTimeoutRef.current = setTimeout(() => {
      isJumpingRef.current = false;
    }, 600);

    const targetY = jumpTargetY({
      category: cat,
      menuContainerY: menuContainerYRef.current,
      categoryRelativeOffsets: categoryRelativeOffsetsRef.current,
      tabBarHeight: 52,
    });
    scrollViewRef.current?.scrollTo({ y: targetY, animated: true });

    const tabX = tabPillScrollX({
      activeCategory: cat,
      tabPillOffsets: tabPillOffsetsRef.current,
      paddingLeft: 24,
    });
    tabScrollViewRef.current?.scrollTo({ x: tabX, animated: true });
  };

  const handleScroll = (e: any) => {
    if (isJumpingRef.current) return;
    const scrollY = e.nativeEvent?.contentOffset?.y ?? 0;
    const nextCat = activeCategoryAt({
      scrollY,
      menuContainerY: menuContainerYRef.current,
      categoryRelativeOffsets: categoryRelativeOffsetsRef.current,
      categories: categoryNames,
      tabBarHeight: 52,
    });
    if (nextCat !== activeCategory) {
      setActiveCategory(nextCat);
      const tabX = tabPillScrollX({
        activeCategory: nextCat,
        tabPillOffsets: tabPillOffsetsRef.current,
        paddingLeft: 24,
      });
      tabScrollViewRef.current?.scrollTo({ x: tabX, animated: true });
    }
  };

  const handleAddDish = (dish: RestaurantPageDish, sourceRef?: React.RefObject<View | null>) => {
    if (!page?.restaurant || !page?.branch?.id) return;
    if (isDishAddPending(dish.id) || dish.isSoldOutToday || !dish.isAvailable) return;

    const displayName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
    const displayDesc =
      language === 'sw' && dish.descriptionSw ? dish.descriptionSw : dish.descriptionEn || '';

    void requestAddToCart(
      {
        dishId: dish.id,
        dishName: displayName,
        dishNameSwahili: dish.nameSw,
        description: displayDesc,
        restaurantId: page.restaurant.id,
        restaurantName: page.restaurant.name,
        branchId: page.branch.id,
        branchName: page.branch.name || page.restaurant.name,
        priceTzs: dish.priceTzs,
        imageUrl: dish.photoUrl || undefined,
      },
      { sourceRef }
    );
  };

  const getDishCartQty = (dishId: string) =>
    items.filter((i) => i.dishId === dishId).reduce((sum, i) => sum + i.quantity, 0);

  const handleRequestCustomDish = () => {
    router.push({ pathname: '/(tabs)/custom', params: { restaurantId: page?.restaurant?.id || id } });
  };

  if (pageQuery.isLoading) {
    return (<><RestaurantHeadMeta restaurant={{ id: String(id || '1'), name: 'MloHub Restaurant' }} lang={language === 'sw' ? 'sw' : 'en'} /><RestaurantSkeleton /></>);
  }

  if (pageQuery.error) {
    return <RestaurantErrorView message={pageQuery.error} onRetry={pageQuery.reload} />;
  }

  if (!page || page.status === 'NOT_FOUND') {
    return (
      <RestaurantErrorView
        message={t('restPageNotFoundTitle')}
        onRetry={pageQuery.reload}
      />
    );
  }

  if (page.status === 'NOT_AVAILABLE' || !page.restaurant || !page.branch) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={t('restPageBack')}
          >
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.topTitle} numberOfLines={1}>
            {page.restaurant?.name || t('restPageNotAvailableTitle')}
          </Text>
          <View style={styles.iconBtn} />
        </View>
        <View style={styles.centerEmpty}>
          <EmptyState
            title={t('restPageNotAvailableTitle')}
            message={t('restPageNotAvailableSub')}
            icon="storefront-outline"
            actionTitle={t('restPageBack')}
            onAction={() => router.back()}
          />
        </View>
      </SafeAreaView>
    );
  }

  const isFavorite = favorites.includes(page.restaurant.id);
  const bottomPad =
    totalItems > 0
      ? RESTAURANT_CART_BAR_HEIGHT + Math.max(insets.bottom, Spacing.md) + Spacing.xl
      : Math.max(insets.bottom, Spacing.md) + Spacing.xl;

  const cachedMinutes = pageQuery.cachedAt
    ? Math.max(1, Math.round((serverNow() - pageQuery.cachedAt) / 60000))
    : null;
  const cachedLabel =
    cachedMinutes != null
      ? cachedMinutes < 60
        ? t('discoveryUpdatedMinAgo').replace('{count}', String(cachedMinutes))
        : t('discoveryUpdatedHrAgo').replace('{count}', String(Math.round(cachedMinutes / 60)))
      : '';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <RestaurantHeadMeta
        restaurant={{ id: page.restaurant.id, name: page.restaurant.name, cuisine: page.restaurant.cuisine, area: page.restaurant.areaLabel, address: page.branch.address, coverImage: page.restaurant.coverImageUrl }}
        lang={language === 'sw' ? 'sw' : 'en'}
      />
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('restPageBack')}
        >
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.topTitle} numberOfLines={1}>
          {page.restaurant.name}
        </Text>

        <View style={styles.topActions}>
          {page.customMealsEnabled ? (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={handleRequestCustomDish}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={t('restPageCustomDishLink')}
            >
              <Ionicons name="sparkles-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => page.restaurant && void shareRestaurantLink(page.restaurant)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('common.ui.share')}
          >
            <Ionicons name="share-social-outline" size={21} color={colors.textPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => void toggleFavorite(page.restaurant!.id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('savedFavorites')}
          >
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={22}
              color={isFavorite ? colors.error : colors.textPrimary}
            />
          </TouchableOpacity>
        </View>
      </View>

      <View style={isTwoCol ? styles.desktopBodyRow : styles.mobileBodyWrap}>
        <ScrollView
          ref={scrollViewRef}
          style={styles.menuScrollFlex}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: isTwoCol ? Spacing.xxl : bottomPad },
          ]}
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={[1]}
          onScroll={handleScroll}
          scrollEventThrottle={16}
        >
          <View>
            {pageQuery.isShowingCached && cachedLabel ? (
              <Banner
                variant="warning"
                title={t('discoveryOfflineCachedBanner')}
                message={cachedLabel}
                style={styles.cachedBanner}
              />
            ) : null}

            <RestaurantHeroCard
              page={page}
              onOpenReserve={page.reservationsEnabled ? () => setIsReserveModalOpen(true) : undefined}
            />
            <RestaurantInfoCard page={page} />
            <RestaurantStampBanner restaurantId={page.restaurant.id} />
          </View>

          <View style={styles.stickyTabsWrap}>
            <CategoryTabBar
              categories={categoryNames}
              activeCategory={activeCategory}
              onSelectCategory={handleTabPress}
              tabScrollViewRef={tabScrollViewRef}
              onPillLayout={(cat, layout) => {
                tabPillOffsetsRef.current[cat] = layout;
              }}
            />
          </View>

          <View
            onLayout={(e) => {
              menuContainerYRef.current = e.nativeEvent.layout.y;
            }}
          >
            <RestaurantMenuList
              categories={page.categories}
              isTwoCol={isTwoCol}
              onAddDish={handleAddDish}
              isDishPending={isDishAddPending}
              getDishCartQty={getDishCartQty}
              onSectionLayout={(cat, relY) => {
                categoryRelativeOffsetsRef.current[cat] = relY;
              }}
              customMealsEnabled={page.customMealsEnabled}
              onRequestCustomDish={handleRequestCustomDish}
            />

            <RestaurantLocationCard page={page} />
            <RestaurantReviewsCard page={page} />
          </View>
        </ScrollView>

        {isTwoCol ? (
          <RestaurantDesktopCartPanel
            deliveryFeeFromTzs={page.serviceFacts?.deliveryFeeFromTzs}
            onReviewOrder={() => setIsCartOpen(true)}
          />
        ) : null}
      </View>

      {!isTwoCol ? (
        <RestaurantBottomCartBar
          itemCount={totalItems}
          subtotalTzs={subtotalTzs}
          onPress={() => setIsCartOpen(true)}
        />
      ) : null}

      <CustomerCartHost
        hideFloatingButton
        isVerifiedRestaurant={page.restaurant.isVerified}
      />

      {page.reservationsEnabled && isReserveModalOpen ? (
        <Suspense fallback={null}>
          <ReservationModal
            visible={isReserveModalOpen}
            restaurant={{ id: page.restaurant.id, name: page.restaurant.name, cuisine: page.restaurant.cuisine, neighborhood: page.restaurant.areaLabel || '' } as any}
            onClose={() => setIsReserveModalOpen(false)}
          />
        </Suspense>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border, gap: Spacing.sm },
    iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Typography.heading3, color: colors.textPrimary, flex: 1, textAlign: 'center' },
    topActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xxs },
    scrollContent: { flexGrow: 1 },
    mobileBodyWrap: { flex: 1 },
    desktopBodyRow: { flex: 1, flexDirection: 'row', maxWidth: DESKTOP_MAX_WIDTH, width: '100%', alignSelf: 'center' },
    menuScrollFlex: { flex: 1 },
    cachedBanner: { margin: Spacing.md },
    stickyTabsWrap: { backgroundColor: colors.background, zIndex: 20 },
    centerEmpty: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  });
