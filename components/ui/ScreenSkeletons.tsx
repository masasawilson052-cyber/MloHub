import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Skeleton, SkeletonCard, SkeletonRow } from './Skeleton';

export const TrackingScreenSkeleton: React.FC = () => (
  <View style={styles.pad}>
    <Skeleton height={160} borderRadius={16} />
    <Skeleton height={28} width="65%" />
    <SkeletonRow />
    <SkeletonCard />
  </View>
);

export const OrdersScreenSkeleton: React.FC = () => (
  <View style={styles.pad}>
    <Skeleton height={110} borderRadius={16} />
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </View>
);

export const PaymentScreenSkeleton: React.FC = () => (
  <View style={styles.pad}>
    <Skeleton height={44} width="50%" />
    <SkeletonCard />
    <Skeleton height={52} borderRadius={12} />
  </View>
);

export const PaymentsHistorySkeleton: React.FC = () => (
  <View style={styles.pad}>
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </View>
);

const styles = StyleSheet.create({
  pad: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
});
