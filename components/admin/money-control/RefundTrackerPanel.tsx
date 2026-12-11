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
        setFeedback(isSw ? 'Rejesho limetumwa kwa mtoa huduma.' : 'Refund marked sent to provider.');
      } else if (modalMode.kind === 'RETRY') {
        await MoneyControlRepository.retryFailedRefund(modalMode.item.id, vals.reason);
        setFeedback(isSw ? 'Rejesho limewekwa tena kwenye foleni.' : 'Refund re-queued for provider retry.');
      } else if (modalMode.kind === 'ALT_PHONE') {
        const res = await MoneyControlRepository.routeFailedRefundAltPhone({
          refundRequestId: modalMode.item.id,
          altPhone: vals.altPhone || '',
          customerConfirmed: Boolean(vals.customerConfirmed),
          reason: vals.reason,
        });
        setFeedback(
          res.needsSecondAdminApproval
            ? isSw
              ? 'Namba si ya mteja iliyothibitishwa — inasubiri idhini ya msimamizi wa pili.'
              : 'Number differs from verified phone — awaiting second admin approval.'
            : isSw
            ? 'Namba imelingana — rejesho limeidhinishwa kutumwa.'
            : 'Phone matched customer verified number — queued for dispatch.'
        );
      } else {
        await MoneyControlRepository.secondApproveAltPhoneRefund(modalMode.item.id, vals.reason);
        setFeedback(isSw ? 'Msimamizi wa pili ameidhinisha malipo ya namba mbadala.' : 'Second admin approved alternate-phone refund.');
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
          {isSw ? 'Ufuatiliaji wa Marejesho Hadi Mtoa Huduma Athibitishe' : 'Traceable Refunds (Until Provider Confirmed)'}
        </Text>
        <View style={styles.topControls}>
          <TouchableOpacity
            style={[styles.filterPill, { borderColor: stuckOnly ? '#DC2626' : colors.border, backgroundColor: stuckOnly ? '#FEF2F2' : colors.card }]}
            onPress={() => setStuckOnly((v) => !v)}
          >
            <Text style={{ color: stuckOnly ? '#B91C1C' : colors.textPrimary, fontSize: 12, fontWeight: '800' }}>
              {isSw ? `Zaidi ya saa 24 (${snapshot?.stuckOver24hCount ?? 0})` : `Stuck > 24h (${snapshot?.stuckOver24hCount ?? 0})`}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.filterPill, { borderColor: colors.border }]} onPress={load}>
            <Ionicons name="refresh" size={14} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}

      {(snapshot?.refunds || []).length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
            {isSw ? 'Hakuna marejesho katika kichujio hiki.' : 'No refunds match this filter.'}
          </Text>
        </View>
      ) : (
        (snapshot?.refunds || []).map((r) => {
          const isFailed = r.status === 'FAILED' || r.status === 'MANUAL_ACTION_REQUIRED';
          const isConfirmed = r.status === 'REFUNDED' || r.status === 'PARTIALLY_REFUNDED';
          const canSecondApprove = r.needsSecondAdminApproval && user?.id && user.id !== r.altPayoutRequestedBy;
          const borderColor = r.isStuck24h || isFailed ? '#DC2626' : isConfirmed ? '#16A34A' : colors.border;

          return (
            <View key={r.id} style={[styles.card, { backgroundColor: colors.card, borderColor }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {r.orderNumber || r.paymentId} · {formatTzs(r.approvedAmountTzs ?? r.requestedAmountTzs)}
                </Text>
                <View style={styles.badgeRow}>
                  {r.isStuck24h ? <Text style={styles.badgeRed}>&gt; {r.hoursWaiting}h</Text> : null}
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
                  { label: isSw ? 'Imeombwa' : 'Requested', at: r.requestedAt, done: Boolean(r.requestedAt) },
                  { label: isSw ? 'Imeidhinishwa' : 'Approved', at: r.approvedAt, done: Boolean(r.approvedAt) || isConfirmed },
                  { label: isSw ? 'Imetumwa' : 'Sent to provider', at: r.sentToProviderAt, done: Boolean(r.sentToProviderAt) || isConfirmed },
                  { label: isFailed ? (isSw ? 'Imeshindikana' : 'Failed') : (isSw ? 'Imethibitishwa' : 'Confirmed'), at: r.confirmedByProviderAt, done: isConfirmed, failed: isFailed },
                ].map((s) => (
                  <View key={s.label} style={styles.stepChip}>
                    <Ionicons
                      name={s.failed ? 'close-circle' : s.done ? 'checkmark-circle' : 'ellipse-outline'}
                      size={14}
                      color={s.failed ? '#DC2626' : s.done ? '#16A34A' : colors.textMuted}
                    />
                    <Text style={[styles.stepText, { color: s.failed ? '#DC2626' : colors.textPrimary }]}>
                      {s.label}{s.at ? ` (${formatDarTime(s.at)})` : ''}
                    </Text>
                  </View>
                ))}
              </View>

              {r.failureReason ? <Text style={styles.error}>{r.failureReason}</Text> : null}
              {r.altPayoutPhone ? (
                <Text style={[styles.meta, { color: '#B45309', fontWeight: '700' }]}>
                  {isSw ? `Namba mbadala: ${r.altPayoutPhone}` : `Alt phone: ${r.altPayoutPhone}`}
                  {r.needsSecondAdminApproval ? (isSw ? ' (Inasubiri msimamizi wa 2)' : ' (Awaiting 2nd admin approval)') : ''}
                </Text>
              ) : null}

              <View style={styles.btnRow}>
                {r.status === 'APPROVED' ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#2563EB' }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'SEND_PROVIDER', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{isSw ? 'Rekodi Imetumwa Selcom' : 'Record Sent to Provider'}</Text>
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
                    <Text style={styles.btnTextLight}>{isSw ? 'Jaribu tena' : 'Retry'}</Text>
                  </TouchableOpacity>
                ) : null}
                {isFailed ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#D97706' }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'ALT_PHONE', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{isSw ? 'Lipa namba nyingine' : 'Pay another number'}</Text>
                  </TouchableOpacity>
                ) : null}
                {canSecondApprove ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#16A34A' }]}
                    onPress={() => {
                      setActionError(null);
                      setModalMode({ kind: 'SECOND_APPROVE', item: r });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{isSw ? 'Idhinisha (Msimamizi wa 2)' : '2nd Admin Approve'}</Text>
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
            ? isSw ? 'Rekodi Rejesho Limetumwa' : 'Record Refund Sent to Provider'
            : modalMode?.kind === 'RETRY'
            ? isSw ? 'Jaribu Tena Rejesho' : 'Retry Failed Refund'
            : modalMode?.kind === 'ALT_PHONE'
            ? isSw ? 'Lipa Kwenye Namba Nyingine' : 'Pay Refund to Another Number'
            : isSw ? 'Idhini ya Msimamizi wa Pili' : 'Second Admin Approval'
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
  heading: { fontSize: 15, fontWeight: '800', flex: 1 },
  filterPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  emptyBox: { borderWidth: 1, borderRadius: 10, padding: 12 },
  card: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '800', flex: 1 },
  badgeRow: { flexDirection: 'row', gap: 6 },
  badgeRed: { backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeGreen: { backgroundColor: '#DCFCE7', color: '#15803D', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeAmber: { backgroundColor: '#FFF7ED', color: '#C2410C', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  meta: { fontSize: 12 },
  timeline: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepText: { fontSize: 11, fontWeight: '700' },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnTextLight: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  error: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
  feedback: { color: '#15803D', fontSize: 12, fontWeight: '700' },
});
