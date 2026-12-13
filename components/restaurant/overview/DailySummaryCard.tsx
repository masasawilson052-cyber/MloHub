import { Typography } from '../../../theme/typography';
import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantDailyPerformance } from '../../../types/domain';
import { formatTzs } from '../../../utils/formatters';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { translate } from '../../../i18n/translate';

export interface DailySummaryCardProps {
  summary: RestaurantDailyPerformance | null;
  language: 'en' | 'sw';
}

function formatAcceptSeconds(seconds: number | null, isSw: boolean): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return translate("restaurant.dailySummary.s", isSw ? 'sw' : 'en', { v0: Math.round(seconds) });
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  if (rem === 0) return translate("restaurant.dailySummary.m", isSw ? 'sw' : 'en', { v0: mins });
  return translate("restaurant.dailySummary.mS", isSw ? 'sw' : 'en', { v0: mins, v1: rem });
}

export const DailySummaryCard: React.FC<DailySummaryCardProps> = ({ summary, language }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isSw = language === 'sw';

  if (!summary) return null;

  const showFinance =
    Boolean(summary.canViewFinance) &&
    typeof summary.foodSalesTzs === 'number' &&
    typeof summary.netEarningsTzs === 'number';

  const onTimeLabel =
    typeof summary.onTimeReadyRatePct === 'number'
      ? `${Math.round(summary.onTimeReadyRatePct)}%`
      : '—';

  const ratingLabel =
    typeof summary.averageRatingToday === 'number'
      ? `${summary.averageRatingToday.toFixed(1)} (${summary.reviewsCountToday ?? 0})`
      : '—';

  return (
    <View style={styles.card} testID="daily-summary-card">
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Ionicons name="today-outline" size={20} color={colors.primary} />
          <Text style={styles.title}>{t('portalToday')}</Text>
        </View>
        {summary.date ? <Text style={styles.dateLabel}>{summary.date}</Text> : null}
      </View>

      {showFinance && (
        <View style={styles.financeGrid}>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>{t('portalFoodSales')}</Text>
            <Text style={styles.metricValue}>{formatTzs(summary.foodSalesTzs || 0)}</Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>{t('portalMloHubCommission')}</Text>
            <Text style={styles.metricValue}>{formatTzs(summary.mlohubCommissionTzs || 0)}</Text>
          </View>
          <View style={[styles.metricTile, styles.netTile]}>
            <Text style={styles.metricLabel}>{t('portalNetEarnings')}</Text>
            <Text style={[styles.metricValue, styles.netValue]}>
              {formatTzs(summary.netEarningsTzs || 0)}
            </Text>
          </View>
        </View>
      )}

      <View style={styles.opsGrid}>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{t('portalOrders')}</Text>
          <Text style={styles.metricValue}>{summary.ordersCount}</Text>
          {((summary.inProgressOrdersCount ?? 0) + (summary.unpaidPendingCount ?? 0)) > 0 && (
            <Text style={styles.subNote}>
              {translate('portal.summary.inProgress', isSw ? 'sw' : 'en', {
                count: String((summary.inProgressOrdersCount ?? 0) + (summary.unpaidPendingCount ?? 0)),
              })}
            </Text>
          )}
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{t('portalMissedOrders')}</Text>
          <Text style={[styles.metricValue, summary.missedOrdersCount > 0 && styles.dangerValue]}>
            {summary.missedOrdersCount}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{t('portalMedianAccept')}</Text>
          <Text style={styles.metricValue}>
            {formatAcceptSeconds(summary.medianAcceptSeconds, isSw)}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{t('portalOnTimeReady')}</Text>
          <Text style={styles.metricValue}>{onTimeLabel}</Text>
          {summary.delayedCount > 0 && (
            <Text style={styles.subNote}>
              {`${t('portalDelayedOrders')}: ${summary.delayedCount}`}
            </Text>
          )}
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>{t('portalRatingToday')}</Text>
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
      fontSize: Typography.heading.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    dateLabel: {
      fontSize: Typography.caption.fontSize,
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
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    metricValue: {
      fontSize: Typography.heading.fontSize,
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
      fontSize: Typography.caption.fontSize,
      color: colors.warning,
      fontWeight: '600',
      marginTop: 2,
    },
  });
