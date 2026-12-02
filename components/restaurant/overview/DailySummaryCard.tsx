import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantDailyPerformance } from '../../../types/domain';
import { formatTzs } from '../../../utils/formatters';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';

export interface DailySummaryCardProps {
  summary: RestaurantDailyPerformance | null;
  language: 'en' | 'sw';
}

function formatAcceptSeconds(seconds: number | null, isSw: boolean): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return isSw ? `sek ${Math.round(seconds)}` : `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  if (rem === 0) return isSw ? `dak ${mins}` : `${mins}m`;
  return isSw ? `dak ${mins} sek ${rem}` : `${mins}m ${rem}s`;
}

export const DailySummaryCard: React.FC<DailySummaryCardProps> = ({ summary, language }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isSw = language === 'sw';

  if (!summary) return null;

  const showFinance =
    summary.canViewFinance &&
    summary.foodSalesTzs !== null &&
    summary.netEarningsTzs !== null;

  const onTimeLabel =
    summary.onTimeReadyRatePct !== null
      ? `${Math.round(summary.onTimeReadyRatePct)}%`
      : '—';

  const ratingLabel =
    summary.averageRatingToday !== null
      ? `${summary.averageRatingToday.toFixed(1)} (${summary.reviewsCountToday})`
      : '—';

  return (
    <View style={styles.card} testID="daily-summary-card">
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Ionicons name="today-outline" size={20} color={colors.primary} />
          <Text style={styles.title}>{isSw ? 'Leo' : 'Today'}</Text>
        </View>
        {summary.date ? <Text style={styles.dateLabel}>{summary.date}</Text> : null}
      </View>

      {showFinance && (
        <View style={styles.financeGrid}>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>{isSw ? 'Mauzo ya chakula' : 'Food sales'}</Text>
            <Text style={styles.metricValue}>{formatTzs(summary.foodSalesTzs || 0)}</Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>{isSw ? 'Kamisheni ya MloHub' : 'MloHub commission'}</Text>
            <Text style={styles.metricValue}>{formatTzs(summary.mlohubCommissionTzs || 0)}</Text>
          </View>
          <View style={[styles.metricTile, styles.netTile]}>
            <Text style={styles.metricLabel}>{isSw ? 'Mapato halisi' : 'Net earnings'}</Text>
            <Text style={[styles.metricValue, styles.netValue]}>
              {formatTzs(summary.netEarningsTzs || 0)}
            </Text>
          </View>
        </View>
      )}

      <View style={styles.opsGrid}>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{isSw ? 'Maagizo' : 'Orders'}</Text>
          <Text style={styles.metricValue}>{summary.ordersCount}</Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{isSw ? 'Yaliyokosekana' : 'Missed'}</Text>
          <Text style={[styles.metricValue, summary.missedOrdersCount > 0 && styles.dangerValue]}>
            {summary.missedOrdersCount}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{isSw ? 'Muda wa kukubali' : 'Median accept'}</Text>
          <Text style={styles.metricValue}>
            {formatAcceptSeconds(summary.medianAcceptSeconds, isSw)}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{isSw ? 'Tayari kwa wakati' : 'On-time ready'}</Text>
          <Text style={styles.metricValue}>{onTimeLabel}</Text>
          {summary.delayedCount > 0 && (
            <Text style={styles.subNote}>
              {isSw ? `Yaliyochelewa: ${summary.delayedCount}` : `Delayed: ${summary.delayedCount}`}
            </Text>
          )}
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{isSw ? 'Tathmini ya leo' : 'Rating today'}</Text>
          <Text style={styles.metricValue}>{ratingLabel}</Text>
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      marginBottom: Spacing.md,
      gap: Spacing.sm,
      ...Shadows.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    dateLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    financeGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    opsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    metricTile: {
      flexGrow: 1,
      flexBasis: 130,
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    netTile: {
      backgroundColor: colors.successSoft,
      borderColor: colors.success,
    },
    metricLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    metricValue: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 2,
    },
    netValue: {
      color: colors.success,
    },
    dangerValue: {
      color: colors.danger,
    },
    subNote: {
      fontSize: 10,
      color: colors.warning,
      fontWeight: '600',
      marginTop: 2,
    },
  });
