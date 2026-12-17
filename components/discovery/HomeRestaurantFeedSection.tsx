import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { DiscoveryFeedCard } from './DiscoveryFeedCard';
import { FeedCardSkeleton } from './FeedCardSkeleton';
import { SlimCustomMealBanner } from './SlimCustomMealBanner';
import { SectionHeader, EmptyState, ErrorState, Button } from '../ui';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface HomeRestaurantFeedSectionProps {
  service: DiscoveryServiceMode;
  isTwoCol: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  primaryRestaurants: DiscoveryFeedItem[];
  fartherAway: DiscoveryFeedItem[];
  nextCursor: string | null;
  hasActiveFilters: boolean;
  favorites: string[];
  offerLabelsByBranch?: Record<string, string>;
  onToggleFavorite: (restaurantId: string) => void;
  onOpenRestaurant: (restaurantId: string) => void;
  onRetry: () => void;
  onClearFilters: () => void;
  onSwitchToTakeaway: () => void;
  onOpenLocation: () => void;
  onStartCustomMeal: () => void;
  onLoadMore: () => void;
}

const FIRST_PAGE_SIZE = 20;

export const HomeRestaurantFeedSection: React.FC<HomeRestaurantFeedSectionProps> = ({
  service,
  isTwoCol,
  isLoading,
  isLoadingMore,
  error,
  primaryRestaurants,
  fartherAway,
  nextCursor,
  hasActiveFilters,
  favorites,
  offerLabelsByBranch,
  onToggleFavorite,
  onOpenRestaurant,
  onRetry,
  onClearFilters,
  onSwitchToTakeaway,
  onOpenLocation,
  onStartCustomMeal,
  onLoadMore,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const firstPageRestaurants = primaryRestaurants.slice(0, FIRST_PAGE_SIZE);
  const overflowRestaurants = primaryRestaurants.slice(FIRST_PAGE_SIZE);

  const renderGrid = (items: DiscoveryFeedItem[], cardService: DiscoveryServiceMode, aboveFoldCount = 0) => (
    <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
      {items.map((item, idx) => (
        <View key={item.branchId} style={isTwoCol ? styles.twoColItem : undefined}>
          <DiscoveryFeedCard
            item={item}
            service={cardService}
            isFavorite={favorites.includes(item.restaurantId)}
            offerLabel={offerLabelsByBranch?.[item.branchId] ?? null}
            onToggleFavorite={() => onToggleFavorite(item.restaurantId)}
            onPress={() => onOpenRestaurant(item.restaurantId)}
            priority={idx < aboveFoldCount ? 'high' : 'normal'}
            isAboveFold={idx < aboveFoldCount}
          />
        </View>
      ))}
    </View>
  );

  if (isLoading) {
    return <FeedCardSkeleton count={isTwoCol ? 4 : 3} twoColumn={isTwoCol} />;
  }

  if (error) {
    return (
      <ErrorState
        title={t('discoveryErrorTitle')}
        message={error}
        retryTitle={t('discoveryErrorRetry')}
        onRetry={onRetry}
      />
    );
  }

  return (
    <View>
      {firstPageRestaurants.length > 0 ? (
        <>
          {renderGrid(firstPageRestaurants, service, 2)}
          <SlimCustomMealBanner onPress={onStartCustomMeal} />
          {overflowRestaurants.length > 0 ? renderGrid(overflowRestaurants, service, 0) : null}
        </>
      ) : hasActiveFilters ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            title={t('discoveryEmptyTitle')}
            message={t('discoveryEmptySubtitle')}
            icon="options-outline"
            actionTitle={t('discoveryFilterClearAll')}
            onAction={onClearFilters}
          />
        </View>
      ) : service === 'DELIVERY' ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            title={t('discoveryEmptyDeliveryAreaTitle')}
            message={t('discoveryEmptyDeliveryAreaSub')}
            icon="bicycle-outline"
            actionTitle={t('discoverySwitchToTakeaway')}
            onAction={onSwitchToTakeaway}
          />
          <Button
            title={t('discoveryChangeLocation')}
            variant="secondary"
            size="md"
            onPress={onOpenLocation}
            style={styles.secondaryEmptyBtn}
          />
        </View>
      ) : (
        <View style={styles.emptyWrap}>
          <EmptyState
            title={t('discoveryEmptyTitle')}
            message={t('discoveryEmptySubtitle')}
            icon="restaurant-outline"
            actionTitle={t('discoveryChangeLocation')}
            onAction={onOpenLocation}
          />
        </View>
      )}

      {isLoadingMore ? (
        <View style={styles.loadingMoreRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loadingMoreText}>{t('discoveryLoadingMore')}</Text>
        </View>
      ) : nextCursor ? (
        <Button
          title={t('discoveryLoadMore')}
          variant="secondary"
          onPress={onLoadMore}
          style={styles.loadMoreBtn}
        />
      ) : null}

      {service === 'DELIVERY' && fartherAway.length > 0 ? (
        <View style={styles.fartherSection}>
          <SectionHeader
            title={t('discoveryFartherAwayTitle')}
            subtitle={t('discoveryFartherAwaySub')}
            style={styles.sectionHeader}
          />
          {renderGrid(fartherAway, 'PICKUP', 0)}
        </View>
      ) : null}

      {firstPageRestaurants.length === 0 && fartherAway.length > 0 ? (
        <SlimCustomMealBanner onPress={onStartCustomMeal} />
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    singleCol: {
      gap: Spacing.xs,
    },
    twoColGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    twoColItem: {
      width: '48.8%',
    },
    emptyWrap: {
      alignItems: 'center',
      paddingBottom: Spacing.md,
    },
    secondaryEmptyBtn: {
      minWidth: 180,
      marginTop: -Spacing.sm,
    },
    loadingMoreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      paddingVertical: Spacing.md,
    },
    loadingMoreText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    loadMoreBtn: {
      marginTop: Spacing.sm,
      marginBottom: Spacing.md,
    },
    fartherSection: {
      marginTop: Spacing.lg,
    },
    sectionHeader: {
      paddingHorizontal: 0,
      marginBottom: Spacing.sm,
    },
  });
