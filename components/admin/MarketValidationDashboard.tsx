import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
/**
 * Stage 11: Market Validation & Demand Intelligence Dashboard
 * Displays privacy-coarsened search demand, zero-result hotspots,
 * supply gap rankings, and discovery conversion funnels for platform operators.
 */

import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { SupplyGapService } from '../../services/SupplyGapService';
import { SupplyGapMetric, ConversionFunnelReport } from '../../types/analytics';

import { useTheme } from '../../context/ThemeContext';

import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';

interface MarketValidationDashboardProps {
  language?: 'en' | 'sw';
}

export const MarketValidationDashboard: React.FC<MarketValidationDashboardProps> = ({
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [selectedWard, setSelectedWard] = useState<string>('ALL');

  const supplyGaps: SupplyGapMetric[] = useMemo(() => {
    return SupplyGapService.computeSupplyGaps();
  }, []);

  const funnelReport: ConversionFunnelReport = useMemo(() => {
    return SupplyGapService.getFunnelReport();
  }, []);

  const wards = useMemo(() => {
    const set = new Set<string>();
    supplyGaps.forEach((g) => set.add(g.wardName));
    return ['ALL', ...Array.from(set)];
  }, [supplyGaps]);

  const filteredGaps = useMemo(() => {
    if (selectedWard === 'ALL') return supplyGaps;
    return supplyGaps.filter((g) => g.wardName === selectedWard);
  }, [supplyGaps, selectedWard]);

  const criticalGapsCount = supplyGaps.filter((g) => g.urgencyLevel === 'CRITICAL').length;
  const highGapsCount = supplyGaps.filter((g) => g.urgencyLevel === 'HIGH').length;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Header & Demo Indicator */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>
            {translate("admin.marketValidationDashbo.marketValidationFoodDemand", language)}
          </Text>
          <Text style={styles.subtitle}>{translate("admin.ui.privacyCoarsenedSearchSignalsAnd")}</Text>
        </View>

        {funnelReport.isFixtureData || supplyGaps.some((g) => g.isFixtureData) ? (
          <View style={styles.demoBadge}>
            <Text style={styles.demoBadgeText}>{translate("admin.ui.demoFixtureData")}</Text>
          </View>
        ) : null}
      </View>

      {/* Summary KPIs */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiVal}>{formatNumber(funnelReport.totalSearches)}</Text>
          <Text style={styles.kpiLabel}>{translate("admin.ui.searchesAnalyzed")}</Text>
          <Text style={styles.kpiSub}>{translate("admin.ui.past7DaysWardCoarsened")}</Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={[styles.kpiVal, { color: colors.danger }]}>{criticalGapsCount}</Text>
          <Text style={styles.kpiLabel}>{translate("admin.ui.criticalSupplyGaps")}</Text>
          <Text style={styles.kpiSub}>{translate("admin.ui.highDemandNearZeroSupply")}</Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={[styles.kpiVal, { color: colors.warning }]}>{highGapsCount}</Text>
          <Text style={styles.kpiLabel}>{translate("admin.ui.highDemandAlerts")}</Text>
          <Text style={styles.kpiSub}>{translate("admin.ui.frequentZeroResultSearches")}</Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={[styles.kpiVal, { color: colors.success }]}>
            {Math.round(funnelReport.clickToOrderRate * 100)}%
          </Text>
          <Text style={styles.kpiLabel}>{translate("admin.ui.clickToOrderConversion")}</Text>
          <Text style={styles.kpiSub}>{translate("admin.ui.fromDiscoveryToCheckout")}</Text>
        </View>
      </View>

      {/* Conversion Funnel Breakdown */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>
          {translate("admin.marketValidationDashbo.discoveryConversionFunnel", language)}
        </Text>
        <Text style={styles.sectionSub}>{translate("admin.ui.customerProgressionFromSearchExecution")}</Text>

        <View style={styles.funnelStepsRow}>
          <View style={styles.funnelStep}>
            <Text style={styles.stepNum}>{funnelReport.totalSearches}</Text>
            <Text style={styles.stepName}>{translate("admin.ui.searches")}</Text>
          </View>
          <Text style={styles.stepArrow}>→</Text>

          <View style={styles.funnelStep}>
            <Text style={styles.stepNum}>{funnelReport.dishImpressions}</Text>
            <Text style={styles.stepName}>{translate("admin.ui.impressions")}</Text>
          </View>
          <Text style={styles.stepArrow}>→</Text>

          <View style={styles.funnelStep}>
            <Text style={styles.stepNum}>{funnelReport.dishClicks}</Text>
            <Text style={styles.stepName}>{translate("admin.ui.dishClicks")}</Text>
          </View>
          <Text style={styles.stepArrow}>→</Text>

          <View style={styles.funnelStep}>
            <Text style={styles.stepNum}>{funnelReport.restaurantViews}</Text>
            <Text style={styles.stepName}>{translate("admin.ui.storeViews")}</Text>
          </View>
          <Text style={styles.stepArrow}>→</Text>

          <View style={styles.funnelStep}>
            <Text style={styles.stepNum}>{funnelReport.cartAdditions}</Text>
            <Text style={styles.stepName}>{translate("admin.ui.cartAdds")}</Text>
          </View>
          <Text style={styles.stepArrow}>→</Text>

          <View style={[styles.funnelStep, styles.funnelStepSuccess]}>
            <Text style={[styles.stepNum, { color: colors.success }]}>{funnelReport.ordersCompleted}</Text>
            <Text style={[styles.stepName, { color: colors.success }]}>{translate("admin.ui.orders")}</Text>
          </View>
        </View>

        <View style={styles.funnelInsightBox}>
          <Text style={styles.funnelInsightText}>
             <Text style={{ fontWeight: '700' }}>{translate("admin.ui.primaryFrictionPoint")}</Text>{' '}
            {funnelReport.funnelDropoffStage}
          </Text>
        </View>
      </View>

      {/* Ward Filter Pills */}
      <View style={styles.filterSection}>
        <Text style={styles.filterTitle}>{translate("admin.ui.filterDemandByWardNeighborhood")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          {wards.map((w) => {
            const isSelected = selectedWard === w;
            return (
              <TouchableOpacity
                key={w}
                style={[styles.filterPill, isSelected && styles.filterPillActive]}
                onPress={() => setSelectedWard(w)}
              >
                <Text style={[styles.filterPillText, isSelected && styles.filterPillTextActive]}>
                  {w === 'ALL' ? 'All Wards' : w}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Unmet Food Demand Table / Cards */}
      <View style={styles.gapsList}>
        <Text style={styles.sectionTitle}>
          {translate("admin.marketValidationDashbo.unmetFoodDemandSupply", language)}
        </Text>
        <Text style={styles.sectionSub}>{translate("admin.ui.rankedBySupplyGapIndex")}</Text>

        {filteredGaps.map((gap) => {
          const isCritical = gap.urgencyLevel === 'CRITICAL';
          const isHigh = gap.urgencyLevel === 'HIGH';

          return (
            <View
              key={gap.id}
              style={[
                styles.gapCard,
                isCritical && styles.gapCardCritical,
                isHigh && styles.gapCardHigh,
              ]}
            >
              <View style={styles.gapHeader}>
                <View>
                  <Text style={styles.dishQueryText}>{gap.categoryOrDish}</Text>
                  <Text style={styles.wardText}> {gap.wardName}</Text>
                </View>

                <View
                  style={[
                    styles.urgencyPill,
                    isCritical && styles.urgencyCritical,
                    isHigh && styles.urgencyHigh,
                  ]}
                >
                  <Text
                    style={[
                      styles.urgencyText,
                      isCritical && styles.urgencyTextCritical,
                      isHigh && styles.urgencyTextHigh,
                    ]}
                  >
                    {gap.urgencyLevel}{' '}{translate("admin.ui.gapIndex")}{' '}{gap.supplyGapIndex})
                  </Text>
                </View>
              </View>

              <View style={styles.metricsRow}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValText}>{gap.searchDemandScore}</Text>
                  <Text style={styles.metricLabelText}>{translate("admin.ui.searches")}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={[styles.metricValText, { color: colors.danger }]}>
                    {gap.zeroResultCount} ({Math.round(gap.zeroResultRate * 100)}%)
                  </Text>
                  <Text style={styles.metricLabelText}>{translate("admin.ui.zeroResults")}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValText}>{gap.verifiedServingRestaurants}</Text>
                  <Text style={styles.metricLabelText}>{translate("admin.ui.verifiedVendors")}</Text>
                </View>
              </View>

              <View style={styles.actionBox}>
                <Text style={styles.actionLabel}>{translate("admin.ui.targetAction")}</Text>
                <Text style={styles.actionText}>{gap.recommendedAction}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  demoBadge: {
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.warning,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.sm,
  },
  demoBadgeText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.warning,
    letterSpacing: 0.5,
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  kpiCard: {
    flex: 1,
    minWidth: 160,
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  kpiVal: {
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  kpiLabel: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 4,
  },
  kpiSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sectionCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  sectionTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  sectionSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
    marginBottom: Spacing.md,
  },
  funnelStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    flexWrap: 'wrap',
    gap: 8,
  },
  funnelStep: {
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.md,
    backgroundColor: colors.surfaceInteractive,
    minWidth: 70,
  },
  funnelStepSuccess: {
    backgroundColor: colors.successSoft,
  },
  stepNum: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  stepName: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  stepArrow: {
    fontSize: Typography.body.fontSize,
    color: colors.textMuted,
    fontWeight: '700',
  },
  funnelInsightBox: {
    marginTop: Spacing.md,
    padding: Spacing.md,
    backgroundColor: colors.infoSoft,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.info,
  },
  funnelInsightText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.info,
    lineHeight: 18,
  },
  filterSection: {
    gap: Spacing.sm,
  },
  filterTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  filterScroll: {
    gap: 8,
    paddingVertical: 4,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterPillText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  filterPillTextActive: {
    color: colors.onPrimary,
  },
  gapsList: {
    gap: Spacing.md,
  },
  gapCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  gapCardCritical: {
    borderLeftWidth: 4,
    borderLeftColor: colors.danger,
  },
  gapCardHigh: {
    borderLeftWidth: 4,
    borderLeftColor: colors.warning,
  },
  gapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 8,
  },
  dishQueryText: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  wardText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  urgencyPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.sm,
    backgroundColor: colors.divider,
  },
  urgencyCritical: {
    backgroundColor: colors.dangerSoft,
  },
  urgencyHigh: {
    backgroundColor: colors.warningSoft,
  },
  urgencyText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  urgencyTextCritical: {
    color: colors.danger,
  },
  urgencyTextHigh: {
    color: colors.warning,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    backgroundColor: colors.appBackground,
    padding: Spacing.sm,
    borderRadius: Radii.sm,
  },
  metricBox: {
    flex: 1,
  },
  metricValText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  metricLabelText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 1,
  },
  actionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  actionLabel: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  actionText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textPrimary,
    flex: 1,
  },
});
