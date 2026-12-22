import React, { useMemo } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  EmptyState,
  ErrorState,
  List,
  SectionHeader,
  Skeleton,
} from '../ui';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { RestaurantFeedCard } from './RestaurantFeedCard';

export interface NearYouFeedProps {
  restaurants: DiscoveryFeedItem[];
  service: DiscoveryServiceMode;
  offerLabelsByBranch: Record<string, string>;
  isLoading: boolean;
  isOffline: boolean;
  error: string | null;
  favorites: string[];
  onToggleFavorite?: (_restaurantId: string) => void;
  onSelectRestaurant: (_restaurant: DiscoveryFeedItem) => void;
  onRetry: () => void;
  onSwitchToPickup: () => void;
  onChangeAddress: () => void;
}

export const NearYouFeed: React.FC<NearYouFeedProps> = ({
  restaurants,
  service,
  offerLabelsByBranch,
  isLoading,
  isOffline,
  error,
  favorites,
  onToggleFavorite,
  onSelectRestaurant,
  onRetry,
  onSwitchToPickup,
  onChangeAddress,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const numColumns = width >= 1280 ? 3 : width >= 1024 ? 2 : 1;
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (isLoading && restaurants.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('homeNearYouTitle')} />
        <View style={styles.skeletonWrap}>
          <View style={styles.skeletonTilesRow}>
            <Skeleton width={148} height={148} borderRadius={Radii.lg} />
            <Skeleton width={148} height={148} borderRadius={Radii.lg} />
          </View>
          {[0, 1, 2].map((idx) => (
            <View key={idx} style={styles.skeletonCard}>
              <Skeleton width="100%" height={180} borderRadius={Radii.lg} />
              <Skeleton width="55%" height={18} borderRadius={6} />
              <Skeleton width="40%" height={14} borderRadius={6} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (error && restaurants.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('homeNearYouTitle')} />
        <ErrorState
          title={t('discoveryErrorTitle')}
          message={error}
          retryTitle={t('discoveryErrorRetry')}
          onRetry={onRetry}
          compact
        />
      </View>
    );
  }

  if (!isLoading && restaurants.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('homeNearYouTitle')} />
        <EmptyState
          icon="pin"
          title={t('homeEmptyTitle')}
          description={t('discoveryEmptyDeliveryAreaSub')}
          actionLabel={service === 'DELIVERY' ? t('discoverySwitchToTakeaway') : t('homeChangeAddress')}
          onAction={service === 'DELIVERY' ? onSwitchToPickup : onChangeAddress}
        />
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <SectionHeader title={t('homeNearYouTitle')} />
      <View style={styles.listContainer}>
        <List
          data={restaurants}
          key={`cols-${numColumns}`}
          numColumns={numColumns}
          scrollEnabled={false}
          keyExtractor={(item) => item.branchId || item.restaurantId}
          renderItem={({ item }) => (
            <View style={numColumns > 1 ? styles.gridCell : undefined}>
              <RestaurantFeedCard
                restaurant={item}
                service={service}
                offerLabel={offerLabelsByBranch[item.branchId] ?? null}
                isOffline={isOffline}
                isFavorite={favorites.includes(item.restaurantId)}
                onToggleFavorite={onToggleFavorite}
                onPress={onSelectRestaurant}
              />
            </View>
          )}
        />
      </View>
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      marginTop: Spacing.md,
    },
    listContainer: {
      paddingHorizontal: Spacing.md,
    },
    gridCell: {
      flex: 1,
      paddingHorizontal: Spacing.xs,
    },
    skeletonWrap: {
      paddingHorizontal: Spacing.md,
      gap: Spacing.md,
    },
    skeletonTilesRow: {
      flexDirection: 'row',
      gap: Spacing.sm + 4,
    },
    skeletonCard: {
      gap: Spacing.xs,
    },
  });
