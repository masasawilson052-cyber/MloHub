import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatTzs } from '../../../utils/formatters';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';
import { DateFilterPreset } from '../EarningsOverview';
import { translate } from '../../../i18n/translate';
import {
  RestaurantBalance,
  RestaurantBalanceRepository,
} from '../../../repositories/restaurantBalance.repository';
import { RestaurantBalanceCard } from './RestaurantBalanceCard';

interface Props {
  restaurantId?: string;
  canEditSchedule?: boolean;
  styles: EarningsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  dateFilter: DateFilterPreset;
  onSelectDateFilter: (preset: DateFilterPreset) => void;
  onExportStatement: () => void;
  availableToSettle: number;
  pendingAmount: number;
  settledAmount: number;
  grossFoodSales: number;
  platformCommission: number;
  refundDeductions: number;
  adjustments: number;
  deliveryShare: number;
  netPayable: number;
}

export const EarningsOverviewTab: React.FC<Props> = ({
  restaurantId,
  canEditSchedule = false,
  styles,
  colors,
  language,
  dateFilter,
  onSelectDateFilter,
  onExportStatement,
  availableToSettle,
  pendingAmount,
  settledAmount,
  grossFoodSales,
  platformCommission,
  refundDeductions,
  adjustments,
  deliveryShare,
  netPayable,
}) => {
  const [balance, setBalance] = useState<RestaurantBalance | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const loadBalance = useCallback(async () => {
    if (!restaurantId) return;
    setBalanceLoading(true);
    try {
      const data = await RestaurantBalanceRepository.getBalance(restaurantId);
      setBalance(data);
    } catch {
      // Non-fatal fallback to existing summary cards
    } finally {
      setBalanceLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadBalance();
  }, [loadBalance]);

  return (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
    {restaurantId ? (
      <RestaurantBalanceCard
        balance={balance}
        loading={balanceLoading}
        canEditSchedule={canEditSchedule}
        language={language}
        onUpdated={loadBalance}
      />
    ) : null}
    <View style={styles.topControlRow}>
      <View style={styles.filterChipGroup}>
        {(['TODAY', '7_DAYS', '30_DAYS', 'CUSTOM'] as const).map((preset) => (
          <TouchableOpacity
            key={preset}
            style={[styles.presetChip, dateFilter === preset && styles.presetChipActive]}
            onPress={() => onSelectDateFilter(preset)}
          >
            <Text style={[styles.presetChipText, dateFilter === preset && styles.presetChipTextActive]}>
              {preset === 'TODAY'
                ? translate("restaurant.analytics.today", language)
                : preset === '7_DAYS'
                ? translate("restaurant.earningsOverview.7Days", language)
                : preset === '30_DAYS'
                ? translate("restaurant.earningsOverview.30Days", language)
                : translate("restaurant.earningsOverview.custom", language)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={styles.exportBtn} onPress={onExportStatement} activeOpacity={0.8}>
        <Ionicons name="download-outline" size={16} color={colors.primary} />
        <Text style={styles.exportBtnText}>{translate("restaurant.earningsOverview.exportStatementCsv", language)}</Text>
      </TouchableOpacity>
    </View>

    <View style={styles.mainMetricsRow}>
      <View style={[styles.metricCard, { borderTopColor: colors.success }]}>
        <Text style={styles.metricLabel}>{translate("restaurant.earningsOverview.availableToSettle", language)}</Text>
        <Text style={[styles.metricVal, { color: colors.success }]}>{formatTzs(availableToSettle)}</Text>
        <Text style={styles.metricSub}>{translate("restaurant.earningsOverview.reconciledOrdersClearFor", language)}</Text>
      </View>

      <View style={[styles.metricCard, { borderTopColor: colors.warning }]}>
        <Text style={styles.metricLabel}>{translate("restaurant.earningsOverview.pending", language)}</Text>
        <Text style={[styles.metricVal, { color: colors.warning }]}>{formatTzs(pendingAmount)}</Text>
        <Text style={styles.metricSub}>{translate("restaurant.earningsOverview.activeKitchenFulfillmentEscrow", language)}</Text>
      </View>

      <View style={[styles.metricCard, { borderTopColor: colors.info }]}>
        <Text style={styles.metricLabel}>{translate("restaurant.earningsOverview.nextPayout", language)}</Text>
        <Text style={[styles.metricVal, { color: colors.info }]}>{formatTzs(settledAmount)}</Text>
        <Text style={styles.metricSub}>{translate("restaurant.earningsOverview.disbursedToMerchantPayout", language)}</Text>
      </View>
    </View>

    <View style={styles.breakdownCard}>
      <Text style={styles.cardSectionHeading}>
        {translate("restaurant.earningsOverview.authoritativeFinancialBreakdown", language)}
      </Text>
      <Text style={styles.cardSectionSub}>
        {translate("restaurant.earningsOverview.directlyAggregatedFromImmutable", language)}
      </Text>

      <View style={styles.breakdownTable}>
        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{translate("restaurant.earningsOverview.grossFoodSales", language)}</Text>
          <Text style={styles.breakdownValue}>{formatTzs(grossFoodSales)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{translate("restaurant.earningsOverview.platformCommission", language)}</Text>
          <Text style={[styles.breakdownValue, { color: colors.textMuted }]}>-{formatTzs(platformCommission)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{translate("restaurant.earningsOverview.customerRefundsDeductions", language)}</Text>
          <Text style={[styles.breakdownValue, { color: colors.danger }]}>-{formatTzs(refundDeductions)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{translate("restaurant.earningsOverview.financialAdjustments", language)}</Text>
          <Text style={[styles.breakdownValue, { color: colors.warning }]}>-{formatTzs(adjustments)}</Text>
        </View>

        {deliveryShare > 0 && (
          <View style={styles.breakdownRow}>
            <Text style={styles.breakdownLabel}>{translate("restaurant.earningsOverview.restaurantDeliveryShare", language)}</Text>
            <Text style={[styles.breakdownValue, { color: colors.success }]}>+{formatTzs(deliveryShare)}</Text>
          </View>
        )}

        <View style={[styles.breakdownRow, styles.breakdownTotalRow]}>
          <Text style={styles.breakdownTotalLabel}>{translate("restaurant.earningsOverview.netRestaurantPayable", language)}</Text>
          <Text style={styles.breakdownTotalValue}>{formatTzs(netPayable)}</Text>
        </View>
      </View>
    </View>
  </ScrollView>
  );
};
