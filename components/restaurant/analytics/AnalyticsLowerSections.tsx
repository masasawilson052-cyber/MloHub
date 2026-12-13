import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnalyticsService } from '../../../services/AnalyticsService';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { formatTzs } from '../../../utils/formatters';
import { translate } from '../../../i18n/translate';

export interface AnalyticsLowerSectionsProps {
  report: any;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: any;
  fmtMoney: (v: number | null | undefined) => string;
  fmtPct: (v: number | null | undefined) => string;
  fmtCount: (v: number | null | undefined) => string;
  fmtMins: (v: number | null | undefined) => string;
}

export const AnalyticsLowerSections: React.FC<AnalyticsLowerSectionsProps> = ({
  report,
  language,
  colors,
  styles,
  fmtMoney,
  fmtPct,
  fmtCount,
  fmtMins,
}) => (
  <>
      {/* 3. DISCOVERY & CONVERSION */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="compass-outline" size={20} color={colors.primary} />
          <View>
            <Text style={styles.sectionTitle}>
              {translate("restaurant.analytics.3DiscoveryConversion", language)}
            </Text>
            <Text style={styles.sectionSub}>
              {translate("restaurant.analytics.searchImpressionsRestaurantProfile", language)}
            </Text>
          </View>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.searchImpressions")}</Text>
            <Text style={styles.kpiValue}>{fmtCount(report.discovery.searchImpressions)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.appearancesInDinerSearch")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.restaurantViews")}</Text>
            <Text style={styles.kpiValue}>{fmtCount(report.discovery.restaurantViews)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.menuDishDetailOpens")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.conversionRateViewsOrders")}</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>
              {fmtPct(report.discovery.conversionRatePct)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.viewsConvertedIntoOrders")}</Text>
          </View>
        </View>

        <View style={styles.subBox}>
          <Text style={styles.subBoxTitle}>
            {translate("restaurant.analytics.lostOpportunitiesZeroOrder", language)}
          </Text>
          {report.lostOpportunities.length === 0 ? (
            <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
          ) : (
            <View style={styles.lostList}>
              {report.lostOpportunities.map((opp: any, idx: number) => (
                <View key={idx} style={styles.lostRow}>
                  <View style={styles.lostLeft}>
                    <Text style={styles.lostDishName}>{opp.dishName}</Text>
                    <Text style={styles.lostReason}>{opp.reason}</Text>
                  </View>
                  <View style={styles.lostBadge}>
                    <Text style={styles.lostBadgeText}>{translate("portal.ui.missedDemand")}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>

      {/* 4. MENU PERFORMANCE */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="restaurant-outline" size={20} color={colors.primary} />
          <View>
            <Text style={styles.sectionTitle}>
              {translate("restaurant.analytics.4MenuPerformance", language)}
            </Text>
            <Text style={styles.sectionSub}>
              {translate("restaurant.analytics.top5SellingDishes", language)}
            </Text>
          </View>
        </View>

        {/* Top 5 Selling Dishes */}
        <Text style={styles.subSectionHeading}>
          {translate("restaurant.analytics.top5SellingDishes2", language)}
        </Text>
        <View style={styles.topDishesList}>
          {report.topOrderedDishes.length === 0 ? (
            <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
          ) : (
            report.topOrderedDishes.map((d: any, index: number) => (
              <View key={index} style={styles.topDishRow}>
                <View style={styles.rankPill}>
                  <Text style={styles.rankText}>#{index + 1}</Text>
                </View>
                <View style={styles.dishNameCol}>
                  <Text style={styles.dishNameText}>{d.name}</Text>
                  {typeof d.revenueTzs === 'number' && d.revenueTzs > 0 && (
                    <Text style={styles.dishSearchSub}>{formatTzs(d.revenueTzs)}</Text>
                  )}
                </View>
                <View style={styles.orderConversionBadge}>
                  <Text style={styles.orderConversionText}>{d.ordersCount}{' '}{translate("portal.ui.orders")}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Low-Converting Dishes */}
        <Text style={[styles.subSectionHeading, { marginTop: Spacing.md }]}>
          {translate("restaurant.analytics.lowConvertingDishesHigh", language)}
        </Text>
        <View style={styles.topDishesList}>
          {report.lowConvertingDishes.length === 0 ? (
            <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
          ) : (
            report.lowConvertingDishes.map((d: any, idx: number) => (
              <View key={idx} style={styles.topDishRow}>
                <View style={styles.dishNameCol}>
                  <Text style={styles.dishNameText}>{d.name}</Text>
                  <Text style={styles.dishSearchSub}>
                    {d.viewsCount}{' '}{translate("portal.ui.views")}{' '}{d.ordersCount}{' '}{translate("portal.ui.orders")}</Text>
                </View>
                <View style={[styles.orderConversionBadge, { backgroundColor: colors.warningSoft }]}>
                  <Text style={[styles.orderConversionText, { color: colors.warning }]}>
                    {d.conversionPct}{translate("portal.ui.conv")}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Unavailable-Item Demand */}
        <Text style={[styles.subSectionHeading, { marginTop: Spacing.md }]}>
          {translate("restaurant.analytics.unavailableItemDemand86", language)}
        </Text>
        <View style={styles.lostList}>
          {report.unavailableItemDemand.length === 0 ? (
            <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
          ) : (
            report.unavailableItemDemand.map((item: any, idx: number) => (
              <View key={idx} style={styles.lostRow}>
                <View style={styles.lostLeft}>
                  <Text style={styles.lostDishName}>{item.dishName}</Text>
                  <Text style={styles.lostReason}>{item.reason}</Text>
                </View>
                <View style={styles.lostBadge}>
                  <Text style={styles.lostBadgeText}>
                    {item.missedDemandCount && item.missedDemandCount > 0
                      ? `${item.missedDemandCount} missed views`
                      : 'Out of stock'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      </View>

      {/* 5. BRANCH PERFORMANCE */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="git-branch-outline" size={20} color={colors.primary} />
          <View>
            <Text style={styles.sectionTitle}>
              {translate("restaurant.analytics.5BranchPerformanceMulti", language)}
            </Text>
            <Text style={styles.sectionSub}>
              {translate("restaurant.analytics.salesVolumeFulfillmentSpeed", language)}
            </Text>
          </View>
        </View>

        {report.branchPerformance.length === 0 ? (
          <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
        ) : (
          <View style={styles.branchList}>
            {report.branchPerformance.map((branch: any) => (
              <View key={branch.branchId} style={styles.branchRow}>
                <View style={styles.branchInfo}>
                  <Text style={styles.branchName}>{branch.branchName}</Text>
                  <Text style={styles.branchSub}>
                    {branch.ordersCount > 0
                      ? `${branch.ordersCount} orders in period`
                      : AnalyticsService.ZERO_DATA_LABEL}
                  </Text>
                </View>
                <View style={styles.branchMetricsRow}>
                  <View style={styles.branchMetricCol}>
                    <Text style={styles.branchMetricLabel}>{translate("portal.ui.sales")}</Text>
                    <Text style={styles.branchMetricValue}>{fmtMoney(branch.salesTzs)}</Text>
                  </View>
                  <View style={styles.branchMetricCol}>
                    <Text style={styles.branchMetricLabel}>{translate("portal.ui.prepSpeed")}</Text>
                    <Text style={styles.branchMetricValue}>{fmtMins(branch.avgPrepMinutes)}</Text>
                  </View>
                  <View style={styles.branchMetricCol}>
                    <Text style={styles.branchMetricLabel}>{translate("portal.ui.cancelRate")}</Text>
                    <Text style={styles.branchMetricValue}>
                      {fmtPct(branch.cancellationRatePct)}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
  </>
);
