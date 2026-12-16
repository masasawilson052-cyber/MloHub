import { Typography } from '../../theme/typography';
import { Colors } from '../../theme/colors';
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { formatTzs } from '../../config/platformFees';
import { useSettlementsPayouts } from './settlements/useSettlementsPayouts';
import { PayoutLimitsCard } from './settlements/PayoutLimitsCard';
import { SettlementsListPanel } from './settlements/SettlementsListPanel';
import { PayoutsListPanel } from './settlements/PayoutsListPanel';
import { SettlementModals } from './settlements/SettlementModals';
import { AdminRestaurantBalancesPanel } from './settlements/AdminRestaurantBalancesPanel';
import { AdminCashReportPanel } from './settlements/AdminCashReportPanel';
import { AdminMoneyOutPanel } from './settlements/AdminMoneyOutPanel';
import { AdminFinanceReportsPanel } from './settlements/AdminFinanceReportsPanel';
import { AdminOpeningBalancesPanel } from './settlements/AdminOpeningBalancesPanel';
import { translate } from '../../i18n/translate';

interface SettlementsPayoutsCenterProps {
  language?: 'en' | 'sw';
}

export const SettlementsPayoutsCenter: React.FC<SettlementsPayoutsCenterProps> = ({ language = 'en' }) => {
  const { colors } = useTheme();
  const { user } = useAuth();
  const isSw = language === 'sw';
  const [activeTab, setActiveTab] = useState<'MONEY_OUT' | 'SETTLEMENTS' | 'PAYOUTS' | 'BALANCES' | 'OPENING_BALANCES' | 'CASH' | 'REPORTS'>('MONEY_OUT');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const s = useSettlementsPayouts(activeTab === 'PAYOUTS' ? 'PAYOUTS' : 'SETTLEMENTS', statusFilter, searchQuery);

  const statusChips =
    activeTab === 'SETTLEMENTS'
      ? ['ALL', 'PENDING_APPROVAL', 'CALCULATED', 'APPROVED', 'PAYOUT_PENDING', 'PAID', 'ON_HOLD']
      : ['ALL', 'QUEUED', 'PROCESSING', 'SUCCESS', 'FAILED'];

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate("admin.settlementsPayoutsCent.safeSettlementsPayoutsFour", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {translate("admin.settlementsPayoutsCent.oneAdminApprovesMaker", isSw ? 'sw' : 'en')}
          </Text>
        </View>
        <TouchableOpacity style={[styles.refreshBtn, { borderColor: colors.border, backgroundColor: colors.card }]} onPress={s.loadData}>
          <Ionicons name="refresh" size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: Typography.caption.fontSize }}>{translate("admin.adminRestaurantHealth.refresh", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      <PayoutLimitsCard limits={s.limits} language={language} onUpdated={s.loadData} />

      {s.financeSummary ? (
        <View style={styles.kpiRow}>
          <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate("admin.settlementsPayoutsCent.awaitingApproval", isSw ? 'sw' : 'en')}</Text>
            <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{s.financeSummary.calculatedSettlements}</Text>
          </View>
          <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate("admin.refundTracker.approved", isSw ? 'sw' : 'en')}</Text>
            <Text style={[styles.kpiVal, { color: colors.info }]}>{s.financeSummary.approvedSettlements}</Text>
          </View>
          <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate("admin.settlementsPayoutsCent.totalDisbursed", isSw ? 'sw' : 'en')}</Text>
            <Text style={[styles.kpiVal, { color: colors.success }]}>{formatTzs(s.financeSummary.paidOutTzs)}</Text>
          </View>
        </View>
      ) : null}

      <View style={styles.controlsRow}>
        <View style={styles.tabPair}>
          {(['MONEY_OUT', 'SETTLEMENTS', 'PAYOUTS', 'BALANCES', 'OPENING_BALANCES', 'CASH', 'REPORTS'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              style={[
                styles.tabBtn,
                { borderColor: activeTab === t ? colors.primary : colors.border, backgroundColor: activeTab === t ? colors.primary : colors.card },
              ]}
              onPress={() => {
                setActiveTab(t);
                setStatusFilter('ALL');
              }}
            >
              <Text style={{ color: activeTab === t ? colors.white : colors.textPrimary, fontWeight: '800', fontSize: Typography.caption.fontSize }}>
                {t === 'MONEY_OUT'
                  ? translate("admin.moneyOut.tab", isSw ? 'sw' : 'en')
                  : t === 'OPENING_BALANCES'
                    ? translate("admin.moneyControls.openingTab", isSw ? 'sw' : 'en')
                  : t === 'REPORTS'
                    ? translate("invoicing.tab", isSw ? 'sw' : 'en')
                  : t === 'SETTLEMENTS'
                  ? translate("admin.settlementsPayoutsCent.settlements", isSw ? 'sw' : 'en')
                  : t === 'PAYOUTS'
                    ? translate("admin.settlementsPayoutsCent.payouts", isSw ? 'sw' : 'en')
                    : t === 'BALANCES'
                      ? translate("admin.balances.tab", isSw ? 'sw' : 'en')
                      : translate("admin.cash.tab", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          style={[styles.search, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.card }]}
          placeholder={translate("admin.settlementsPayoutsCent.searchReference", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
        {statusChips.map((st) => (
          <TouchableOpacity
            key={st}
            style={[styles.chip, { borderColor: statusFilter === st ? colors.primary : colors.border, backgroundColor: statusFilter === st ? colors.primary : colors.card }]}
            onPress={() => setStatusFilter(st)}
          >
            <Text style={{ color: statusFilter === st ? colors.white : colors.textSecondary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{st}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {s.error ? <Text style={styles.error}>{s.error}</Text> : null}
      {s.feedback ? <Text style={styles.feedback}>{s.feedback}</Text> : null}

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 32 }}>
        {activeTab === 'MONEY_OUT' ? (
          <AdminMoneyOutPanel currentUserId={user?.id} language={language} />
        ) : activeTab === 'OPENING_BALANCES' ? (
          <AdminOpeningBalancesPanel language={language} />
        ) : activeTab === 'REPORTS' ? (
          <AdminFinanceReportsPanel currentUserId={user?.id} language={language} />
        ) : activeTab === 'BALANCES' ? (
          <AdminRestaurantBalancesPanel currentUserId={user?.id} language={language} />
        ) : activeTab === 'CASH' ? (
          <AdminCashReportPanel language={language} />
        ) : s.loading ? (
          <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
        ) : activeTab === 'SETTLEMENTS' ? (
          <SettlementsListPanel
            settlements={s.settlements}
            selectedIds={s.selectedIds}
            currentUserId={user?.id}
            limits={s.limits}
            busy={s.busy}
            language={language}
            onToggleSelect={s.toggleSelect}
            onBulkApprove={s.bulkApprove}
            onBulkRelease={s.bulkRelease}
            onApproveSingle={s.approveSingle}
            onOpenRelease={s.openReleaseModal}
            onOpenHold={s.setHoldTarget}
            onInspect={s.inspectSettlement}
          />
        ) : (
          <PayoutsListPanel payouts={s.payouts} language={language} onOpenRetry={s.setRetryTarget} />
        )}
      </ScrollView>

      <SettlementModals
        language={language}
        busy={s.busy}
        detailData={s.detailData}
        holdTarget={s.holdTarget}
        releaseTarget={s.releaseTarget}
        retryTarget={s.retryTarget}
        onCloseDetail={() => s.setDetailData(null)}
        onCloseHold={() => s.setHoldTarget(null)}
        onCloseRelease={() => s.setReleaseTarget(null)}
        onCloseRetry={() => s.setRetryTarget(null)}
        onSubmitHold={s.submitHold}
        onSubmitRelease={s.releaseSingle}
        onSubmitRetry={s.submitRetry}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  sub: { fontSize: Typography.caption.fontSize, marginTop: 2, lineHeight: 17 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 12, flexWrap: 'wrap' },
  kpiCard: { flex: 1, minWidth: 130, borderWidth: 1, borderRadius: 10, padding: 10 },
  kpiLabel: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  kpiVal: { fontSize: Typography.heading.fontSize, fontWeight: '900', marginTop: 2 },
  controlsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' },
  tabPair: { flexDirection: 'row', gap: 8 },
  tabBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, minWidth: 180, flex: 1, fontSize: Typography.caption.fontSize },
  chipScroll: { maxHeight: 38, marginBottom: 10 },
  chipRow: { gap: 6, alignItems: 'center' },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  error: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', marginBottom: 8 },
  feedback: { color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '800', marginBottom: 8 },
  center: { padding: 32, alignItems: 'center' },
});
