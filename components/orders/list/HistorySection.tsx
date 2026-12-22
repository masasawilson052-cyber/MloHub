import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Order } from '../../../types/domain';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { MonthBucket } from './groupOrdersByMonth';
import { HistoryRow } from './HistoryRow';
import { HistoryActionKind } from './historyActions';

export interface HistorySectionProps {
  buckets: MonthBucket<Order>[];
  ratedStarsByOrder: Record<string, number>;
  isDesktop?: boolean;
  onPressRow: (_order: Order) => void;
  onAction: (_action: HistoryActionKind, _order: Order) => void;
}

export const HistorySection: React.FC<HistorySectionProps> = ({
  buckets,
  ratedStarsByOrder,
  isDesktop = false,
  onPressRow,
  onAction,
}) => {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (buckets.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {buckets.map((bucket) => (
        <View key={bucket.key} style={styles.monthGroup}>
          <Text style={styles.monthTitle}>{bucket.title}</Text>
          <View style={styles.rows}>
            {bucket.items.map((ord) => (
              <HistoryRow
                key={ord.id}
                order={ord}
                ratedStars={ratedStarsByOrder[ord.id]}
                isDesktop={isDesktop}
                onPressRow={onPressRow}
                onAction={onAction}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.lg,
    },
    monthGroup: {
      gap: Spacing.sm,
    },
    monthTitle: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textSecondary,
    },
    rows: {
      gap: Spacing.sm,
    },
  });
