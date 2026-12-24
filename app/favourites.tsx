import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { FavouriteDishCard } from '../components/favourites/FavouriteDishCard';
import { FavouriteRestaurantRow } from '../components/favourites/FavouriteRestaurantRow';
import { useFavouriteToggle } from '../components/favourites/useFavouriteToggle';
import { ConnectionNotice } from '../components/ConnectionNotice';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { SavedFirstStatusBar } from '../components/ui/SavedFirstStatusBar';
import { Skeleton } from '../components/ui/Skeleton';
import { DESKTOP_MIN_WIDTH } from '../constants/layout';
import { useAuth } from '../context/AuthContext';
import { useCustomerLocation } from '../context/CustomerLocationContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useSavedFirst } from '../hooks/useSavedFirst';
import { useTabBarInset } from '../components/navigation/useTabBarInset';
import { useCartInteraction } from '../hooks/useCartInteraction';
import { CACHE_TTL_MS } from '../services/offlineCacheLogic';
import {
  FavouriteDishItem,
  FavouriteRestaurantItem,
  FavouritesRepository,
  MyFavouritesResult,
} from '../repositories/favourites.repository';
import { Radii } from '../theme/radius';
import { Spacing } from '../theme/spacing';
import { Typography } from '../theme/typography';

export default function FavouritesScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const { location } = useCustomerLocation();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const tabBarInset = useTabBarInset();
  const router = useRouter();
  const { openDishSheet } = useCartInteraction();

  const [localOverride, setLocalOverride] = useState<MyFavouritesResult | null>(null);
  const [showAllDishes, setShowAllDishes] = useState(false);

  const favQuery = useSavedFirst<MyFavouritesResult>(
    `favourites_${user?.id || 'anon'}`,
    () => FavouritesRepository.getMyFavourites(location?.latitude ?? null, location?.longitude ?? null),
    { ttlMs: CACHE_TTL_MS.DEFAULT, userScoped: true, enabled: isAuthenticated }
  );
  const data = localOverride ?? favQuery.data ?? { dishes: [], restaurants: [] };
  const loading = isAuthenticated && favQuery.showSkeleton && favQuery.data == null;

  useEffect(() => {
    setLocalOverride(null);
  }, [favQuery.data]);

  const { toggle: toggleDish } = useFavouriteToggle({
    isFavourite: (id) => data.dishes.some((d) => d.id === id),
    setLocalFavourite: (id, saved) => {
      if (!saved) {
        setLocalOverride({
          ...data,
          dishes: data.dishes.filter((d) => d.id !== id),
        });
      } else {
        void favQuery.reload();
      }
    },
    kind: 'DISH',
  });

  const handleUnfavouriteRestaurant = (id: string) => {
    setLocalOverride({
      ...data,
      restaurants: data.restaurants.filter((r) => r.id !== id),
    });
  };

  const visibleDishes = showAllDishes ? data.dishes : data.dishes.slice(0, 4);
  const isEmpty = !loading && data.dishes.length === 0 && data.restaurants.length === 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('profileBackLabel')}
        >
          <Icon name="back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {t('favouritesTitle')}
        </Text>
      </View>

      <ConnectionNotice scope="browsing" savedAt={favQuery.savedAt} onRetry={() => { void favQuery.reload(); }} />
      <SavedFirstStatusBar isRefreshing={favQuery.isRefreshing} savedAt={favQuery.savedAt} />
      <ScrollView contentContainerStyle={[styles.content, isDesktop ? styles.contentDesktop : null, { paddingBottom: tabBarInset + Spacing.xl }]}>
        {!isAuthenticated ? (
          <Card variant="outlined" padding="lg" style={styles.emptyCard}>
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
              {t('profileSignedOutTitle')}
            </Text>
            <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
              {t('profileSignedOutBody')}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/auth/phone?returnTo=/favourites' as any)}
              style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Text style={[styles.ctaText, { color: colors.textInverse }]}>
                {t('profileSignedOutCta')}
              </Text>
            </TouchableOpacity>
          </Card>
        ) : loading && data.dishes.length === 0 && data.restaurants.length === 0 ? (
          <View style={styles.section}>
            <Skeleton height={160} borderRadius={12} />
            <Skeleton height={160} borderRadius={12} />
          </View>
        ) : isEmpty ? (
          <Card variant="outlined" padding="lg" style={styles.emptyCard}>
            <Icon name="heart" size={32} color={colors.primary} />
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
              {t('favouritesEmptyTitle')}
            </Text>
            <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
              {t('favouritesEmptyBody')}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)')}
              style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Text style={[styles.ctaText, { color: colors.textInverse }]}>
                {t('favouritesEmptyCta')}
              </Text>
            </TouchableOpacity>
          </Card>
        ) : (
          <>
            {data.dishes.length > 0 ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                    {t('favouritesDishesTitle')}
                  </Text>
                  {!showAllDishes && data.dishes.length > 4 ? (
                    <TouchableOpacity
                      onPress={() => setShowAllDishes(true)}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.seeAll, { color: colors.primary }]}>
                        {t('favouritesSeeAll', { count: data.dishes.length })}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={styles.grid}>
                  {visibleDishes.map((dish: FavouriteDishItem) => (
                    <View key={dish.id} style={styles.gridItem}>
                      <FavouriteDishCard
                        dish={dish}
                        onToggleHeart={(id) => void toggleDish(id)}
                        onPress={(d) =>
                          void openDishSheet({
                            dishId: d.id,
                            dishName: d.nameEn,
                            dishNameSwahili: d.nameSw,
                            restaurantId: d.restaurantId,
                            restaurantName: d.restaurantName,
                            branchId: d.branchId || '',
                            priceTzs: d.priceTzs,
                            imageUrl: d.imageUrl,
                          })
                        }
                      />
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {data.restaurants.length > 0 ? (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                  {t('favouritesRestaurantsTitle')}
                </Text>
                <View style={styles.restList}>
                  {data.restaurants.map((rest: FavouriteRestaurantItem) => (
                    <FavouriteRestaurantRow
                      key={rest.id}
                      restaurant={rest}
                      onToggleHeart={handleUnfavouriteRestaurant}
                      onPress={(r) =>
                        router.push({ pathname: '/restaurant/[id]', params: { id: r.id } })
                      }
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  headerTitle: { ...Typography.heading },
  content: {
    padding: Spacing.md,
    gap: Spacing.lg,
  },
  contentDesktop: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  emptyCard: {
    borderRadius: Radii.lg,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyTitle: { ...Typography.heading, textAlign: 'center' },
  emptyBody: { ...Typography.body, textAlign: 'center' },
  ctaBtn: {
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.xs,
  },
  ctaText: { ...Typography.label },
  section: { gap: Spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { ...Typography.heading },
  seeAll: { ...Typography.label },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  gridItem: {
    width: '48%',
  },
  restList: { gap: Spacing.sm },
});
