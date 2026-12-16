import { Typography } from '../../../theme/typography';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { RefundsRepository } from '../../../repositories/refunds.repository';
import { DisputesRepository } from '../../../repositories/disputes.repository';
import {
  RefundRequest,
  FinancialDispute,
  FinancialDisputeStatus,
  RefundResponsibility,
} from '../../../types/domain';
import { formatTzs } from '../../../config/platformFees';
import { RefundActionModals } from './RefundActionModals';
import { translate } from '../../../i18n/translate';

type FilterTab = 'ALL' | 'REQUESTED' | 'APPROVED' | 'COMPLETED' | 'FAILED' | 'DISPUTES';

export const RefundsManagePanel: React.FC = () => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();
  const isSw = language === 'sw';
  const isSuperAdmin =
    user?.role === 'SUPER_ADMIN' ||
    (Array.isArray(user?.roles) && user.roles.includes('SUPER_ADMIN' as any));

  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);
  const [disputes, setDisputes] = useState<FinancialDispute[]>([]);

  const [selectedRefund, setSelectedRefund] = useState<RefundRequest | null>(null);
  const [approvalAmount, setApprovalAmount] = useState('');
  const [approvalResponsibility, setApprovalResponsibility] = useState<RefundResponsibility>('RESTAURANT');

  const [selectedDispute, setSelectedDispute] = useState<FinancialDispute | null>(null);
  const [resolutionOutcome, setResolutionOutcome] = useState<FinancialDisputeStatus>('RESOLVED_CUSTOMER');
  const [resolutionExplanation, setResolutionExplanation] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [refPage, dispPage] = await Promise.all([
        RefundsRepository.listAdminPage({ page: 1, pageSize: 25 }),
        DisputesRepository.listAdminPage({ page: 1, pageSize: 25 }),
      ]);
      setRefunds(refPage.items);
      setDisputes(dispPage.items);
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOpenApprove = (refund: RefundRequest) => {
    if (!isSuperAdmin) {
      showToast({
        message: translate("admin.refundsManage.superAdminRequiredTo", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setSelectedRefund(refund);
    setApprovalAmount(String(refund.requestedAmountTzs || '0'));
    setApprovalResponsibility('RESTAURANT');
  };

  const handleConfirmApproval = async () => {
    if (!selectedRefund) return;
    setBusy(true);
    try {
      const amt = BigInt(approvalAmount.replace(/[^0-9]/g, '') || String(selectedRefund.requestedAmountTzs || 0));
      const res = await RefundsRepository.approveRefund({
        refundRequestId: selectedRefund.id,
        approvedAmountTzs: amt,
        responsibility: approvalResponsibility,
      });
      if (!res.success) {
        showToast({ message: res.error || t('adminActionFailed'), type: 'error' });
        return;
      }
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setSelectedRefund(null);
      await loadData();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDispute = async () => {
    if (!selectedDispute) return;
    if (resolutionExplanation.trim().length < 10) {
      showToast({
        message: translate("admin.refundsManage.pleaseEnterAtLeast", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await DisputesRepository.resolveDispute({
        disputeId: selectedDispute.id,
        status: resolutionOutcome,
        resolution: resolutionExplanation.trim(),
      });
      if (!res.success) {
        showToast({ message: res.error || t('adminActionFailed'), type: 'error' });
        return;
      }
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setSelectedDispute(null);
      setResolutionExplanation('');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const q = searchQuery.toLowerCase().trim();
  const filteredRefunds = refunds.filter((r) => {
    if (activeTab === 'DISPUTES') return false;
    if (activeTab === 'REQUESTED' && r.status !== 'REQUESTED') return false;
    if (activeTab === 'APPROVED' && r.status !== 'APPROVED') return false;
    if (activeTab === 'COMPLETED' && r.status !== 'REFUNDED') return false;
    if (activeTab === 'FAILED' && r.status !== 'FAILED') return false;
    if (!q) return true;
    return r.id.toLowerCase().includes(q) || String(r.orderId || '').toLowerCase().includes(q);
  });

  const tabs: FilterTab[] = ['ALL', 'REQUESTED', 'APPROVED', 'COMPLETED', 'FAILED', 'DISPUTES'];

  return (
    <View style={styles.wrap}>
      <TextInput
        style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary }]}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={translate("admin.refundsManage.searchRefundOrOrder", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.inputPlaceholder}
      />
      <View style={styles.tabRow}>
        {tabs.map((tb) => (
          <TouchableOpacity
            key={tb}
            style={[styles.chip, { backgroundColor: activeTab === tb ? colors.primary : colors.card, borderColor: colors.border }]}
            onPress={() => setActiveTab(tb)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: activeTab === tb ? colors.onPrimary : colors.textPrimary }}>
              {tb}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginVertical: 24 }} color={colors.primary} />
      ) : activeTab === 'DISPUTES' ? (
        disputes.map((d) => (
          <View key={d.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <Text style={{ fontWeight: '800', color: colors.textPrimary }}>{d.id}</Text>
              <Text style={{ fontWeight: '800', fontSize: Typography.caption.fontSize, color: colors.warning }}>{d.status}</Text>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>{d.description}</Text>
            {['OPEN', 'UNDER_REVIEW', 'EVIDENCE_REQUIRED'].includes(d.status) && (
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  if (!isSuperAdmin) {
                    showToast({ message: 'SUPER_ADMIN required.', type: 'error' });
                    return;
                  }
                  setSelectedDispute(d);
                  setResolutionOutcome('RESOLVED_CUSTOMER');
                  setResolutionExplanation('');
                }}
              >
                <Text style={styles.actionBtnText}>{translate("admin.refundsManage.resolveDispute", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      ) : (
        filteredRefunds.map((r) => (
          <View key={r.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <Text style={{ fontWeight: '900', color: colors.textPrimary }}>
                {formatTzs(Number(r.requestedAmountTzs || 0))}
              </Text>
              <Text style={{ fontWeight: '800', fontSize: Typography.caption.fontSize, color: colors.primary }}>{r.status}</Text>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>
              {r.orderId || r.id} • {r.reasonDetail || r.reasonCode || '—'}
            </Text>
            {r.status === 'REQUESTED' && (
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                onPress={() => handleOpenApprove(r)}
              >
                <Text style={styles.actionBtnText}>{translate("admin.refundsManage.approveRefund", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}

      <RefundActionModals
        selectedRefund={selectedRefund}
        approvalAmount={approvalAmount}
        onChangeApprovalAmount={setApprovalAmount}
        approvalResponsibility={approvalResponsibility}
        onChangeResponsibility={setApprovalResponsibility}
        onCloseRefund={() => setSelectedRefund(null)}
        onConfirmRefund={handleConfirmApproval}
        selectedDispute={selectedDispute}
        resolutionOutcome={resolutionOutcome}
        onChangeOutcome={setResolutionOutcome}
        resolutionExplanation={resolutionExplanation}
        onChangeExplanation={setResolutionExplanation}
        onCloseDispute={() => setSelectedDispute(null)}
        onConfirmDispute={handleConfirmDispute}
        busy={busy}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: Typography.bodySmall.fontSize },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionBtn: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, marginTop: 4 },
  actionBtnText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
