import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatTzs } from '../../../utils/formatters';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';
import { DateFilterPreset } from '../EarningsOverview';

interface Props {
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
}) => (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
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
                ? language === 'sw' ? 'Leo' : 'Today'
                : preset === '7_DAYS'
                ? language === 'sw' ? 'Siku 7' : '7 Days'
                : preset === '30_DAYS'
                ? language === 'sw' ? 'Siku 30' : '30 Days'
                : language === 'sw' ? 'Desturi' : 'Custom'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={styles.exportBtn} onPress={onExportStatement} activeOpacity={0.8}>
        <Ionicons name="download-outline" size={16} color={colors.primary} />
        <Text style={styles.exportBtnText}>{language === 'sw' ? 'Pakua Taarifa (CSV)' : 'Export Statement (CSV)'}</Text>
      </TouchableOpacity>
    </View>

    <View style={styles.mainMetricsRow}>
      <View style={[styles.metricCard, { borderTopColor: colors.success }]}>
        <Text style={styles.metricLabel}>{language === 'sw' ? 'INAYOPATIKANA KUHAMISHWA' : 'AVAILABLE TO SETTLE'}</Text>
        <Text style={[styles.metricVal, { color: colors.success }]}>{formatTzs(availableToSettle)}</Text>
        <Text style={styles.metricSub}>{language === 'sw' ? 'Kiasi kilichothibitishwa jikoni' : 'Reconciled orders clear for disbursement'}</Text>
      </View>

      <View style={[styles.metricCard, { borderTopColor: colors.warning }]}>
        <Text style={styles.metricLabel}>{language === 'sw' ? 'INASUBIRI KUKAGULIWA' : 'PENDING'}</Text>
        <Text style={[styles.metricVal, { color: colors.warning }]}>{formatTzs(pendingAmount)}</Text>
        <Text style={styles.metricSub}>{language === 'sw' ? 'Oda zilizopo kwenye maandalizi' : 'Active kitchen fulfillment & escrow clearing'}</Text>
      </View>

      <View style={[styles.metricCard, { borderTopColor: colors.info }]}>
        <Text style={styles.metricLabel}>{language === 'sw' ? 'MALIPO YALIYOTUMWA' : 'NEXT PAYOUT'}</Text>
        <Text style={[styles.metricVal, { color: colors.info }]}>{formatTzs(settledAmount)}</Text>
        <Text style={styles.metricSub}>{language === 'sw' ? 'Kiasi kilichotolewa kwenye akaunti' : 'Disbursed to merchant payout destination'}</Text>
      </View>
    </View>

    <View style={styles.breakdownCard}>
      <Text style={styles.cardSectionHeading}>
        {language === 'sw' ? 'Mchanganuo Rasmi wa Kifedha' : 'Authoritative Financial Breakdown'}
      </Text>
      <Text style={styles.cardSectionSub}>
        {language === 'sw'
          ? 'Hesabu hizi zinatokana na jedwali rasmi la kumbukumbu ya mauzo na makato.'
          : 'Directly aggregated from immutable order ledger snapshots and adjustments.'}
      </Text>

      <View style={styles.breakdownTable}>
        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{language === 'sw' ? 'Mauzo ya Vyakula (Gross)' : 'Gross Food Sales'}</Text>
          <Text style={styles.breakdownValue}>{formatTzs(grossFoodSales)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{language === 'sw' ? 'Makato ya Jukwaa (Commission)' : 'Platform Commission'}</Text>
          <Text style={[styles.breakdownValue, { color: colors.textMuted }]}>-{formatTzs(platformCommission)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{language === 'sw' ? 'Marejesho ya Fedha' : 'Customer Refunds Deductions'}</Text>
          <Text style={[styles.breakdownValue, { color: colors.danger }]}>-{formatTzs(refundDeductions)}</Text>
        </View>

        <View style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{language === 'sw' ? 'Marekebisho ya Kifedha' : 'Financial Adjustments'}</Text>
          <Text style={[styles.breakdownValue, { color: colors.warning }]}>-{formatTzs(adjustments)}</Text>
        </View>

        {deliveryShare > 0 && (
          <View style={styles.breakdownRow}>
            <Text style={styles.breakdownLabel}>{language === 'sw' ? 'Mapato ya Usafirishaji (Mgahawa)' : 'Restaurant Delivery Share'}</Text>
            <Text style={[styles.breakdownValue, { color: colors.success }]}>+{formatTzs(deliveryShare)}</Text>
          </View>
        )}

        <View style={[styles.breakdownRow, styles.breakdownTotalRow]}>
          <Text style={styles.breakdownTotalLabel}>{language === 'sw' ? 'Kiasi Halisi Kinacholipwa' : 'Net Restaurant Payable'}</Text>
          <Text style={styles.breakdownTotalValue}>{formatTzs(netPayable)}</Text>
        </View>
      </View>
    </View>
  </ScrollView>
);
