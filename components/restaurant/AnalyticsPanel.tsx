import React, { useState, useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatTzs } from '../../utils/formatters';
import { useTheme } from '../../context/ThemeContext';
import { AnalyticsService, RestaurantAnalyticsReport } from '../../services/AnalyticsService';
import { Order, Payment, MenuItem, RestaurantBranch, RestaurantFinancialSummary } from '../../types/domain';
import { translate } from '../../i18n/translate';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { createStyles } from './analytics/analyticsStyles';
import { AnalyticsLowerSections } from './analytics/AnalyticsLowerSections';
import { ServerAnalyticsPanel } from './analytics/ServerAnalyticsSection';
import { isSupabaseConfigured } from '../../lib/supabase';
import { formatNumber } from '../../utils/format';
export type AnalyticsDatePreset = 'TODAY' | '7_DAYS' | '30_DAYS' | 'CUSTOM';
export interface DiscoveryAnalyticsData {
  menuFreshnessPercentage: number;
  averageOrderValueTzs: number;
  topOrderedDishes?: { name: string; ordersCount: number; revenueTzs?: number }[];
  lostOpportunities: { dishName: string; reason: string }[];
  hasOrderData?: boolean;
  hasDiscoveryData?: boolean;
  operational?: RestaurantAnalyticsReport['operational'];
  commercial?: RestaurantAnalyticsReport['commercial'];
  discovery?: RestaurantAnalyticsReport['discovery'];
  lowConvertingDishes?: RestaurantAnalyticsReport['lowConvertingDishes'];
  unavailableItemDemand?: RestaurantAnalyticsReport['unavailableItemDemand'];
  branchPerformance?: RestaurantAnalyticsReport['branchPerformance'];
}
export interface AnalyticsPanelProps {
  data: DiscoveryAnalyticsData;
  restaurantId?: string;
  branchId?: string;
  orders?: Order[];
  payments?: Payment[];
  menuItems?: MenuItem[];
  branches?: RestaurantBranch[];
  financialSummary?: RestaurantFinancialSummary | null;
  language?: 'en' | 'sw';
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  data,
  restaurantId = '',
  branchId,
  orders,
  payments,
  menuItems,
  branches,
  financialSummary,
  language = 'en',
}) => {
  if (isSupabaseConfigured() && restaurantId) {
    return (
      <ServerAnalyticsPanel
        restaurantId={restaurantId}
        branchId={branchId}
        language={language}
      />
    );
  }
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [datePreset, setDatePreset] = useState<AnalyticsDatePreset>('30_DAYS');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const { fromDate, toDate } = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (datePreset === 'TODAY') {
      return { fromDate: todayStart.toISOString(), toDate: now.toISOString() };
    }
    if (datePreset === '7_DAYS') {
      const from = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);
      return { fromDate: from.toISOString(), toDate: now.toISOString() };
    }
    if (datePreset === '30_DAYS') {
      const from = new Date(todayStart.getTime() - 30 * 24 * 60 * 60 * 1000);
      return { fromDate: from.toISOString(), toDate: now.toISOString() };
    }
    return {
      fromDate: customFrom ? new Date(customFrom).toISOString() : null,
      toDate: customTo ? new Date(customTo).toISOString() : null,
    };
  }, [datePreset, customFrom, customTo]);

  const report: RestaurantAnalyticsReport = useMemo(() => {
    if (orders !== undefined || menuItems !== undefined || branches !== undefined) {
      return AnalyticsService.computeRestaurantAnalytics({
        restaurantId,
        orders: orders || [],
        payments: payments || [],
        menuItems: menuItems || [],
        branches: branches || [],
        financialSummary: financialSummary || null,
        fromDate,
        toDate,
      });
    }

    const hasOrders =
      data.hasOrderData ??
      ((data.topOrderedDishes && data.topOrderedDishes.length > 0) || data.averageOrderValueTzs > 0);

    return {
      hasOrderData: Boolean(hasOrders),
      hasDiscoveryData: Boolean(data.hasDiscoveryData),
      menuFreshnessPercentage: data.menuFreshnessPercentage,
      averageOrderValueTzs: data.averageOrderValueTzs,
      operational: data.operational || {
        totalOrders: hasOrders ? (data.topOrderedDishes || []).reduce((s, d) => s + d.ordersCount, 0) : null,
        acceptanceRatePct: null,
        cancellationRatePct: null,
        avgPrepTimeMinutes: null,
        avgAcceptanceTimeMinutes: null,
        lateOrderRatePct: null,
        soldOutItemRatePct: null,
      },
      commercial: data.commercial || {
        grossFoodSalesTzs: hasOrders && data.averageOrderValueTzs > 0 ? data.averageOrderValueTzs : null,
        netSalesTzs: null,
        averageOrderValueTzs: hasOrders && data.averageOrderValueTzs > 0 ? data.averageOrderValueTzs : null,
        deliveryOrdersCount: 0,
        pickupOrdersCount: 0,
        dineInOrdersCount: 0,
        deliverySharePct: null,
        pickupSharePct: null,
        dineInSharePct: null,
      },
      discovery: data.discovery || {
        searchImpressions: null,
        restaurantViews: null,
        conversionRatePct: null,
      },
      topOrderedDishes: data.topOrderedDishes || [],
      lowConvertingDishes: data.lowConvertingDishes || [],
      unavailableItemDemand:
        data.unavailableItemDemand ||
        (data.lostOpportunities || []).map((l) => ({
          dishName: l.dishName,
          reason: l.reason,
        })),
      lostOpportunities: data.lostOpportunities || [],
      branchPerformance: data.branchPerformance || [],
    };
  }, [
    restaurantId,
    orders,
    payments,
    menuItems,
    branches,
    financialSummary,
    fromDate,
    toDate,
    data,
  ]);

  const fmtPct = (v: number | null | undefined) =>
    AnalyticsService.formatMetric(v, (n) => `${n}%`);
  const fmtMins = (v: number | null | undefined) =>
    AnalyticsService.formatMetric(v, (n) => `${n} min`);
  const fmtMoney = (v: number | null | undefined) =>
    AnalyticsService.formatMetric(v, (n) => formatTzs(n));
  const fmtCount = (v: number | null | undefined) =>
    AnalyticsService.formatMetric(v, (n) => formatNumber(n));

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.container}>
      {/* Telemetry Hero Banner */}
      <View style={styles.heroBanner}>
        <View style={styles.heroLeft}>
          <Ionicons name="stats-chart" size={24} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>
              {translate("restaurant.analytics.operationalCommercialDemandTelemetry", language)}
            </Text>
            <Text style={styles.heroSub}>
              {translate("restaurant.analytics.authoritativePerformanceIntelligenceDerived", language)}
            </Text>
          </View>
        </View>
      </View>

      {/* Date Filter Bar */}
      <View style={styles.filterCard}>
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>
            {translate("restaurant.analytics.dateWindow", language)}
          </Text>
          <View style={styles.presetPills}>
            {(
              [
                { id: 'TODAY', label: translate("restaurant.analytics.today", language) },
                { id: '7_DAYS', label: translate("restaurant.analytics.7Days", language) },
                { id: '30_DAYS', label: translate("restaurant.analytics.30Days", language) },
                { id: 'CUSTOM', label: translate("restaurant.analytics.custom", language) },
              ] as { id: AnalyticsDatePreset; label: string }[]
            ).map((preset) => {
              const active = datePreset === preset.id;
              return (
                <TouchableOpacity
                  key={preset.id}
                  style={[styles.presetPill, active && styles.presetPillActive]}
                  onPress={() => setDatePreset(preset.id)}
                >
                  <Text style={[styles.presetPillText, active && styles.presetPillTextActive]}>
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {datePreset === 'CUSTOM' && (
          <View style={styles.customDateRow}>
            <View style={styles.dateInputWrap}>
              <Text style={styles.dateInputLabel}>{translate("portal.ui.fromYyyyMmDd")}</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="2026-09-01"
                placeholderTextColor={colors.textMuted}
                value={customFrom}
                onChangeText={setCustomFrom}
              />
            </View>
            <View style={styles.dateInputWrap}>
              <Text style={styles.dateInputLabel}>{translate("portal.ui.toYyyyMmDd")}</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="2026-09-28"
                placeholderTextColor={colors.textMuted}
                value={customTo}
                onChangeText={setCustomTo}
              />
            </View>
          </View>
        )}
      </View>

      {/* 1. OPERATIONAL METRICS */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="speedometer-outline" size={20} color={colors.primary} />
          <View>
            <Text style={styles.sectionTitle}>
              {translate("restaurant.analytics.1OperationalPerformance", language)}
            </Text>
            <Text style={styles.sectionSub}>
              {translate("restaurant.analytics.orderVolumeAcceptanceVelocity", language)}
            </Text>
          </View>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.totalOrders")}</Text>
            <Text style={styles.kpiValue}>{fmtCount(report.operational.totalOrders)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.ordersInSelectedWindow")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.acceptanceRate")}</Text>
            <Text style={[styles.kpiValue, { color: colors.success }]}>
              {fmtPct(report.operational.acceptanceRatePct)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.acceptedVsTotalIncoming")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.cancellationRate")}</Text>
            <Text style={[styles.kpiValue, { color: colors.danger }]}>
              {fmtPct(report.operational.cancellationRatePct)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.cancelledOrRejectedOrders")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.averagePrepTime")}</Text>
            <Text style={styles.kpiValue}>{fmtMins(report.operational.avgPrepTimeMinutes)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.targetKitchenPreparationTime")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.avgAcceptanceTime")}</Text>
            <Text style={styles.kpiValue}>
              {fmtMins(report.operational.avgAcceptanceTimeMinutes)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.orderPaidToKitchenAcceptance")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.lateOrderRate")}</Text>
            <Text style={[styles.kpiValue, { color: colors.warning }]}>
              {fmtPct(report.operational.lateOrderRatePct)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.exceededPromisedPrepWindow")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.soldOutItemRate")}</Text>
            <Text style={styles.kpiValue}>{fmtPct(report.operational.soldOutItemRatePct)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.dishesCurrentlyMarked86")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.menuFreshnessScore")}</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>
              {report.menuFreshnessPercentage}%
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.verifiedWithinLast7Days")}</Text>
          </View>
        </View>
      </View>

      {/* 2. COMMERCIAL PERFORMANCE */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="cash-outline" size={20} color={colors.success} />
          <View>
            <Text style={styles.sectionTitle}>
              {translate("restaurant.analytics.2CommercialPerformance", language)}
            </Text>
            <Text style={styles.sectionSub}>
              {translate("restaurant.analytics.grossFoodSalesNet", language)}
            </Text>
          </View>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.grossFoodSales")}</Text>
            <Text style={styles.kpiValue}>{fmtMoney(report.commercial.grossFoodSalesTzs)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.beforePlatformCommission")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.netSales")}</Text>
            <Text style={[styles.kpiValue, { color: colors.success }]}>
              {fmtMoney(report.commercial.netSalesTzs)}
            </Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.netRestaurantEntitlement")}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>{translate("portal.ui.averageOrderValue")}</Text>
            <Text style={styles.kpiValue}>{fmtMoney(report.commercial.averageOrderValueTzs)}</Text>
            <Text style={styles.kpiSub}>{translate("portal.ui.completedPaidOrders")}</Text>
          </View>
        </View>

        <View style={styles.subBox}>
          <Text style={styles.subBoxTitle}>
            {translate("restaurant.analytics.fulfillmentChannelMixDelivery", language)}
          </Text>
          {!report.hasOrderData ? (
            <Text style={styles.notEnoughDataText}>{AnalyticsService.ZERO_DATA_LABEL}</Text>
          ) : (
            <View style={styles.channelRow}>
              <View style={styles.channelItem}>
                <Text style={styles.channelLabel}>{translate("portal.ui.delivery")}</Text>
                <Text style={styles.channelValue}>
                  {fmtPct(report.commercial.deliverySharePct)} ({report.commercial.deliveryOrdersCount})
                </Text>
              </View>
              <View style={styles.channelItem}>
                <Text style={styles.channelLabel}>{translate("portal.ui.pickup")}</Text>
                <Text style={styles.channelValue}>
                  {fmtPct(report.commercial.pickupSharePct)} ({report.commercial.pickupOrdersCount})
                </Text>
              </View>
              <View style={styles.channelItem}>
                <Text style={styles.channelLabel}>{translate("portal.ui.dineIn")}</Text>
                <Text style={styles.channelValue}>
                  {fmtPct(report.commercial.dineInSharePct)} ({report.commercial.dineInOrdersCount})
                </Text>
              </View>
            </View>
          )}
        </View>
      </View>

      <AnalyticsLowerSections
        report={report}
        language={language}
        colors={colors}
        styles={styles}
        fmtMoney={fmtMoney}
        fmtPct={fmtPct}
        fmtCount={fmtCount}
        fmtMins={fmtMins}
      />
    </ScrollView>
  );
};
