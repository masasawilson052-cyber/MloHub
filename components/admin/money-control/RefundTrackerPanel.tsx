import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useAuth } from '../../../context/AuthContext';
import { MoneyControlRepository } from '../../../repositories/moneyControl.repository';
import { formatTzs } from '../../../config/platformFees';
import { formatDarTime } from '../../../utils/openingStatus';
import type { AdminRefundQueueItem, AdminRefundQueueSnapshot } from '../../../types/moneyControl';
import { MoneyActionModal } from './MoneyActionModal';
import { translate } from '../../../i18n/translate';

interface Props {
  language: 'en' | 'sw';
}

type ModalMode =
  | { kind: 'SEND_PROVIDER'; item: AdminRefundQueueItem }
  | { kind: 'RETRY'; item: AdminRefundQueueItem }
  | { kind: 'ALT_PHONE'; item: AdminRefundQueueItem }
  | { kind: 'SECOND_APPROVE'; item: AdminRefundQueueItem };

export const RefundTrackerPanel: React.FC<Props> = ({ language }) => {
  const { colors } = useTheme();
  const { user } = useAuth();
  const isSw = language === 'sw';
  const [snapshot, setSnapshot] = useState<AdminRefundQueueSnapshot | null>(null);
  const [stuckOnly, setStuckOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await MoneyControlRepository.getRefundQueue('ALL', stuckOnly);
      setSnapshot(data);
    } catch (e: any) {
      setError(e?.message || 'Failed to load refund tracker.');
    } finally {
      setLoading(false);
    }
  }, [stuckOnly]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (vals: {
    reason: string;
    altPhone?: string;
    customerConfirmed?: boolean;
    providerRef?: string;
  }) => {
    if (!modalMode) return;
    setSubmitting(true);
    setActionError(null);
    try {
      if (modalMode.kind === 'SEND_PROVIDER') {
        await MoneyControlRepository.markRefundSentToProvider(modalMode.item.id, vals.providerRef || '', vals.reason);
        setFeedback(translate("admin.refundTracker.refundMarkedSentTo", isSw ? 'sw' : 'en'));
      } else if (modalMode.kind === 'RETRY') {
        await MoneyControlRepository.retryFailedRefund(modalMode.item.id, vals.reason);
        setFeedback(translate("admin.refundTracker.refundReQueuedFor", isSw ? 'sw' : 'en'));
      } else if (modalMode.kind === 'ALT_PHONE') {
        const res = await MoneyControlRepository.routeFailedRefundAltPhone({
          refundRequestId: modalMode.item.id,
          altPhone: vals.altPhone || '',
          customerConfirmed: Boolean(vals.customerConfirmed),
          reason: vals.reason,
        });
        setFeedback(
          res.needsSecondAdminApproval
            ? translate("admin.refundTracker.numberDiffersFromVerified", isSw ? 'sw' : 'en')
            : translate("admin.refundTracker.phoneMatchedCustomerVerified", isSw ? 'sw' : 'en')
        );
      } else {
        await MoneyControlRepository.secondApproveAltPhoneRefund(modalMode.item.id, vals.reason);
        setFeedback(translate("admin.refundTracker.secondAdminApprovedAlternate", isSw ? 'sw' : 'en'));
      }
      setModalMode(null);
      await load();
    } catch (e: any) {
      setActionError(e?.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>
          {translate("admin.refundTracker.traceableRefundsUntilProvider", isSw ? 'sw' : 'en')}
        </Text>
        <View style={styles.topControls}>
          <TouchableOpacity
            style={[styles.filterPill, { borderColor: stuckOnly ? colors.error : colors.border, backgroundColor: stuckOnly ? colors.dangerSoft : colors.card }]}
            onPress={() => setStuckOnly((v) => !v)}
          >
            <Text style={{ color: stuckOnly ? colors.error : colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '800' }}>
              {translate("admin.refundTracker.stuck24h", isSw ? 'sw' : 'en', { v0: snapshot?.stuckOver24hCount ?? 0 })}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Action" style={[styles.filterPill, { borderColor: colors.border }]} onPress={load}>
            <Ionicons name="refresh" size={14} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}

      {(snapshot?.refunds || []).length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
            {translate("admin.refundTracker.noRefundsMatchThis", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        (snapshot?.refunds || []).map((r) => {
          const isFailed = r.status === 'FAILED' || r.status === 'MANUAL_ACTION_REQUIRED';
          const isConfirmed = r.status === 'REFUNDED' || r.status === 'PARTIALLY_REFUNDED';
          const canSecondApprove = r.needsSecondAdminApproval && user?.id && user.id !== r.altPayoutRequestedBy;
          const borderColor = r.isStuck24h || isFailed ? colors.error : isConfirmed ? colors.success : colors.border;

          return (
            <View key={r.id} style={[styles.card, { backgroundColor: colors.card, borderColor }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {r.orderNumber || r.paymentId} · {formatTzs(r.approvedAmountTzs ?? r.requestedAmountTzs)}
                </Text>
                <View style={styles.badgeRow}>
                  {r.isStuck24h ? <Text style={styles.badgeRed}>&gt; {r.hoursWaiting}{translate("ui.lit.k331")}</Text> : null}
                  <Text style={isConfirmed ? styles.badgeGreen : isFailed ? styles.badgeRed : styles.badgeAmber}>
                    {r.status}
                  </Text>
                </View>
              </View>

              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {r.customerName || r.customerUserId} · {r.reasonCode} · {r.responsibility}
                {r.providerRefundReference ? ` · Ref: ${r.providerRefundReference}` : ''}
              </Text>

              {/* 4-step traceable timeline */}
              <View style={styles.timeline}>
                {[
                  { label: translate("admin.refundTracker.requested", isSw ? 'sw' : 'en'), at: r.requestedAt, done: Boolean(r.requestedAt) },
                  { label: translate("admin.refundTracker.approved", isSw ? 'sw' : 'en'), at: r.approvedAt, done: Boolean(r.approvedAt) || isConfirmed },
                  { label: translate("admin.refundTracker.sentToProvider", isSw ? 'sw' : 'en'), at: r.sentToProviderAt, done: Boolean(r.sentToProviderAt) || isConfirmed },
                  { label: isFailed ? (translate("admin.refundTracker.failed", isSw ? 'sw' : 'en')) : (translate("admin.refundTracker.confirmed", isSw ? 'sw' : 'en')), at: r.confirmedByProviderAt, done: isConfirmed, failed: isFailed },
                ].map((s) => (
                  <View key={s.label} style={styles.stepChip}>
                    <Ionicons
                      name={s.failed ? 'close-circle' : s.done ? 'checkmark-circle' : 'ellipse-outline'}
                      size={14}
                      color={s.failed ? colors.error : s.done ? colors.success : colors.textMuted}
                    />
                    <Text style={[styles.stepText, { color: s.failed ? colors.error : colors.textPrimary }]}>
                      {s.label}{s.at ? ` (${formatDarTime(s.at)})` : ''}
                    </Text>
                  </View>
                ))}
              </View>

              {r.failureReason ? <Text style={styles.error}>{r.failureReason}</Text> : null}
              {r.altPayoutPhone ? (
                <Text style={[styles.meta, { color: colors.warning, fontWeight: '700' }]}>
                  {translate("admin.refundTracker.altPhone", isSw ? 'sw' : 'en', { v0: r.altPayoutPhone })}
                  {r.needsSecondAdminApproval ? (translate("admin.refundTracker.awaiting2ndAdminApproval", isSw ? 'sw' : 'en')) : ''}
                </Text>
              ) : null}

              <View style={styles.btnRow}>
                {r.status === 'APPROVED' ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.info }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'SEND_PROVIDER', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.refundTracker.recordSentToProvider", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
                {isFailed && !r.needsSecondAdminApproval ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'RETRY', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.refundTracker.retry", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
                {isFailed ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.warning }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'ALT_PHONE', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.refundTracker.payAnotherNumber", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
                {canSecondApprove ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.success }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'SECOND_APPROVE', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.refundTracker.2ndAdminApprove", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      <MoneyActionModal
        visible={Boolean(modalMode)}
        title={
          modalMode?.kind === 'SEND_PROVIDER'
            ? translate("admin.refundTracker.recordRefundSentTo", isSw ? 'sw' : 'en')
            : modalMode?.kind === 'RETRY'
            ? translate("admin.refundTracker.retryFailedRefund", isSw ? 'sw' : 'en')
            : modalMode?.kind === 'ALT_PHONE'
            ? translate("admin.refundTracker.payRefundToAnother", isSw ? 'sw' : 'en')
            : translate("admin.refundTracker.secondAdminApproval", isSw ? 'sw' : 'en')
        }
        language={language}
        showProviderRefField={modalMode?.kind === 'SEND_PROVIDER'}
        showAltPhoneFields={modalMode?.kind === 'ALT_PHONE'}
        customerVerifiedPhone={modalMode?.item.customerVerifiedPhone}
        submitting={submitting}
        error={actionError}
        onClose={() => setModalMode(null)}
        onSubmit={handleSubmit}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  center: { padding: 24, alignItems: 'center' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  topControls: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800', flex: 1 },
  filterPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  emptyBox: { borderWidth: 1, borderRadius: 10, padding: 12 },
  card: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', flex: 1 },
  badgeRow: { flexDirection: 'row', gap: 6 },
  badgeRed: { backgroundColor: Colors.errorLight, color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeGreen: { backgroundColor: Colors.successLight, color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeAmber: { backgroundColor: Colors.primaryMuted, color: Colors.primary, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  meta: { fontSize: Typography.caption.fontSize },
  timeline: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepText: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnTextLight: { color: Colors.white, fontSize: Typography.caption.fontSize, fontWeight: '800' },
  error: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  feedback: { color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
