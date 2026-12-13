import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { Payment } from '../../../types/domain';
import { AdminFinanceSummary } from '../../../types/admin';
import { PaymentRepository } from '../../../repositories/payments.repository';
import { AdminFinanceRepository } from '../../../repositories/adminFinance.repository';
import { supabase } from '../../../lib/supabase';
import { formatTzs } from '../../../config/platformFees';
import { PaymentDetailModal } from './PaymentDetailModal';
import { translate } from '../../../i18n/translate';

type PaymentFilter = 'ALL' | 'CAPTURED' | 'PENDING' | 'FAILED' | 'REFUNDED';

export const PaymentsListPanel: React.FC = () => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [statusFilter, setStatusFilter] = useState<PaymentFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [summary, setSummary] = useState<AdminFinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Payment | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const loadPage = useCallback(async () => {
    setLoading(true);
    try {
      const [sum, res] = await Promise.all([
        AdminFinanceRepository.getSummary().catch(() => null),
        PaymentRepository.listAdminPage({
          page,
          pageSize: 20,
          status: statusFilter,
          search: searchQuery.trim() || undefined,
        }),
      ]);
      if (sum) setSummary(sum);
      setPayments(res.items);
      setTotalCount(res.total);
      setHasNext(res.hasNext);
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, searchQuery, showToast, t]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const handleReconcile = async (payment: Payment) => {
    setReconciling(true);
    try {
      const { error } = await supabase.functions.invoke('reconcile-payments', {
        body: { paymentId: payment.id },
      });
      if (error) {
        showToast({ message: error.message, type: 'error' });
        return;
      }
      showToast({
        message: translate("admin.paymentsList.paymentReconciledWithProvider", isSw ? 'sw' : 'en'),
        type: 'success',
      });
      setSelected(null);
      await loadPage();
    } finally {
      setReconciling(false);
    }
  };

  const filters: PaymentFilter[] = ['ALL', 'CAPTURED', 'PENDING', 'FAILED', 'REFUNDED'];

  return (
    <View style={styles.wrap}>
      {summary && (
        <View style={styles.kpiRow}>
          <View style={[styles.kpi, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiVal, { color: colors.success }]}>{formatTzs(summary.capturedVolumeTzs)}</Text>
            <Text style={[styles.kpiLbl, { color: colors.textSecondary }]}>{translate("admin.paymentsList.capturedVolume", isSw ? 'sw' : 'en')}</Text>
          </View>
          <View style={[styles.kpi, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiVal, { color: colors.warning }]}>{summary.pendingPayments}</Text>
            <Text style={[styles.kpiLbl, { color: colors.textSecondary }]}>{translate("admin.paymentsList.pending", isSw ? 'sw' : 'en')}</Text>
          </View>
          <View style={[styles.kpi, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.kpiVal, { color: colors.danger }]}>{summary.failedPayments}</Text>
            <Text style={[styles.kpiLbl, { color: colors.textSecondary }]}>{translate("admin.paymentsList.failed", isSw ? 'sw' : 'en')}</Text>
          </View>
        </View>
      )}

      <TextInput
        style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary }]}
        value={searchQuery}
        onChangeText={(v) => { setSearchQuery(v); setPage(1); }}
        placeholder={translate("admin.paymentsList.searchByReferenceOr", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      <View style={styles.filterRow}>
        {filters.map((f) => (
          <TouchableOpacity
            key={f}
            style={[
              styles.chip,
              {
                backgroundColor: statusFilter === f ? colors.primary : colors.card,
                borderColor: statusFilter === f ? colors.primary : colors.border,
              },
            ]}
            onPress={() => { setStatusFilter(f); setPage(1); }}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: statusFilter === f ? colors.onPrimary : colors.textPrimary }}>
              {f}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginVertical: 24 }} color={colors.primary} />
      ) : payments.length === 0 ? (
        <Text style={{ color: colors.textSecondary, textAlign: 'center', padding: 24 }}>
          {translate("admin.paymentsList.noPaymentsFound", isSw ? 'sw' : 'en')}
        </Text>
      ) : (
        payments.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setSelected(p)}
          >
            <View style={styles.rowTop}>
              <Text style={[styles.amt, { color: colors.textPrimary }]}>{formatTzs(p.amountTzs)}</Text>
              <Text style={[styles.status, { color: p.status === 'SUCCESS' ? colors.success : p.status === 'FAILED' ? colors.danger : colors.warning }]}>
                {p.status}
              </Text>
            </View>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {p.paymentMethod} • {p.externalReference || p.id}
            </Text>
            <Text style={[styles.meta, { color: colors.textTertiary }]}>
              {formatDateTime(p.createdAt, 'en')}
            </Text>
          </TouchableOpacity>
        ))
      )}

      <View style={styles.pager}>
        <TouchableOpacity disabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))}>
          <Text style={{ color: page <= 1 ? colors.textTertiary : colors.primary, fontWeight: '800' }}>
            ← {translate("admin.paymentsList.prev", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
        <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>
          {translate("admin.paymentsList.pageTotal", isSw ? 'sw' : 'en', { v0: page, v1: totalCount })}
        </Text>
        <TouchableOpacity disabled={!hasNext} onPress={() => setPage((p) => p + 1)}>
          <Text style={{ color: !hasNext ? colors.textTertiary : colors.primary, fontWeight: '800' }}>
            {translate("admin.paymentsList.next", isSw ? 'sw' : 'en')} →
          </Text>
        </TouchableOpacity>
      </View>

      <PaymentDetailModal
        payment={selected}
        onClose={() => setSelected(null)}
        onReconcile={handleReconcile}
        reconciling={reconciling}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  kpiRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  kpi: { flex: 1, minWidth: 100, borderWidth: 1, borderRadius: 10, padding: 10, alignItems: 'center' },
  kpiVal: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  kpiLbl: { fontSize: Typography.caption.fontSize, fontWeight: '700', marginTop: 2 },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: Typography.bodySmall.fontSize },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  amt: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  status: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  meta: { fontSize: Typography.caption.fontSize },
  pager: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
});
