import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Card } from '../ui/Card';
import { Skeleton } from '../ui/Skeleton';

export const FeedCardSkeleton: React.FC<{ count?: number; twoColumn?: boolean }> = ({
  count = 3,
  twoColumn = false,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={twoColumn ? styles.twoColGrid : styles.list}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={idx} style={twoColumn ? styles.twoColItem : undefined}>
          <Card variant="outlined" padding="none" style={styles.card}>
            <Skeleton width="100%" height={152} borderRadius={0} />
            <View style={styles.body}>
              <View style={styles.row}>
                <Skeleton width="62%" height={18} borderRadius={Radii.sm} />
                <Skeleton width={52} height={20} borderRadius={Radii.full} />
              </View>
              <Skeleton width="48%" height={14} borderRadius={Radii.sm} />
              <View style={styles.metaRow}>
                <Skeleton width={88} height={14} borderRadius={Radii.sm} />
                <Skeleton width={76} height={14} borderRadius={Radii.sm} />
                <Skeleton width={92} height={14} borderRadius={Radii.sm} />
              </View>
            </View>
          </Card>
        </View>
      ))}
    </View>
  );
};

export const PopularDishSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.horizontalRow}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} variant="outlined" padding="none" style={styles.dishCard}>
          <Skeleton width="100%" height={118} borderRadius={0} />
          <View style={styles.dishBody}>
            <Skeleton width="78%" height={16} borderRadius={Radii.sm} />
            <Skeleton width="52%" height={12} borderRadius={Radii.sm} />
            <Skeleton width="46%" height={15} borderRadius={Radii.sm} />
            <Skeleton width="86%" height={12} borderRadius={Radii.sm} />
          </View>
        </Card>
      ))}
    </ScrollView>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    list: {
      gap: Spacing.sm,
    },
    twoColGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    twoColItem: {
      width: '48.8%',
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
    horizontalRow: {
      flexDirection: 'row',
      gap: Spacing.sm + 4,
      paddingRight: Spacing.sm,
    },
    dishCard: {
      width: 244,
      overflow: 'hidden',
    },
    dishBody: {
      padding: Spacing.sm + 2,
      gap: Spacing.xs,
    },
  });
