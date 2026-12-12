import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Card } from '../ui/Card';
import { Skeleton } from '../ui/Skeleton';

export const FeedCardSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.list}>
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} variant="outlined" padding="none" style={styles.card}>
          <Skeleton width="100%" height={140} borderRadius={0} />
          <View style={styles.body}>
            <View style={styles.row}>
              <Skeleton width="62%" height={18} borderRadius={Radii.sm} />
              <Skeleton width={52} height={20} borderRadius={Radii.full} />
            </View>
            <Skeleton width="48%" height={14} borderRadius={Radii.sm} />
            <View style={styles.metaRow}>
              <Skeleton width={70} height={14} borderRadius={Radii.sm} />
              <Skeleton width={82} height={14} borderRadius={Radii.sm} />
              <Skeleton width={96} height={14} borderRadius={Radii.sm} />
            </View>
          </View>
        </Card>
      ))}
    </View>
  );
};

export const PopularDishSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.list}>
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} variant="outlined" padding="sm" style={styles.dishCard}>
          <View style={styles.dishRow}>
            <Skeleton width={84} height={84} borderRadius={Radii.md} />
            <View style={styles.dishBody}>
              <Skeleton width="75%" height={16} borderRadius={Radii.sm} />
              <Skeleton width="55%" height={13} borderRadius={Radii.sm} />
              <Skeleton width="65%" height={13} borderRadius={Radii.sm} />
            </View>
          </View>
        </Card>
      ))}
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    list: {
      gap: Spacing.sm,
    },
    card: {
      overflow: 'hidden',
      marginBottom: Spacing.xs,
    },
    body: {
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    metaRow: {
      flexDirection: 'row',
      gap: Spacing.md,
    },
    dishCard: {
      marginBottom: Spacing.xs,
    },
    dishRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
      alignItems: 'center',
    },
    dishBody: {
      flex: 1,
      gap: Spacing.xs,
    },
  });
