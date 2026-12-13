import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { MoneyControlRepository } from '../../../repositories/moneyControl.repository';
import { formatTzs } from '../../../config/platformFees';
import type { AdminPaymentQueueSnapshot, PaymentQueueDecision } from '../../../types/moneyControl';
import { MoneyActionModal } from './MoneyActionModal';
import { translate } from '../../../i18n/translate';

interface Props {
  language: 'en' | 'sw';
}

export const PaymentQueuePanel: React.FC<Props> = ({ language }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [queue, setQueue] = useState<AdminPaymentQueueSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [providerReplies, setProviderReplies] = useState<Record<string, { outcome: string; reason: string; isError?: boolean }>>({});
  const [activeDecision, setActiveDecision] = useState<{
    paymentId: string;
    decision: PaymentQueueDecision;
    reviewCaseId?: string;
    title: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await MoneyControlRepository.getPaymentQueue(10);
      setQueue(data);
    } catch (e: any) {
      setError(e?.message || 'Failed to load payment queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleCheckSelcom = async (paymentId: string) => {
    setCheckingId(paymentId);
    try {
      const res = await MoneyControlRepository.checkWithSelcomNow(paymentId);
      setProviderReplies((prev) => ({ ...prev, [paymentId]: { outcome: res.outcome, reason: res.reason } }));
      await loadQueue();
    } catch (e: any) {
      setProviderReplies((prev) => ({
        ...prev,
        [paymentId]: { outcome: 'ERROR', reason: e?.message || 'Selcom check failed.', isError: true },
      }));
    } finally {
      setCheckingId(null);
    }
  };

  const handleConfirmDecision = async (vals: { reason: string; targetOrderId?: string }) => {
    if (!activeDecision) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await MoneyControlRepository.decidePayment({
        paymentId: activeDecision.paymentId,
        decision: activeDecision.decision,
        reason: vals.reason,
        targetOrderId: vals.targetOrderId,
        reviewCaseId: activeDecision.reviewCaseId,
      });
      setActiveDecision(null);
      await loadQueue();
    } catch (e: any) {
      setActionError(e?.message || 'Decision failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !queue) {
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
          {translate("admin.paymentQueue.stuckPayments10Min", isSw ? 'sw' : 'en')}
        </Text>
        <TouchableOpacity style={[styles.refreshBtn, { borderColor: colors.border }]} onPress={loadQueue}>
          <Ionicons name="refresh" size={14} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: Typography.caption.fontSize }}>{translate("admin.adminRestaurantHealth.refresh", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
        {translate("admin.paymentQueue.pending10Min", isSw ? 'sw' : 'en', { v0: queue?.pendingPayments.length ?? 0 })}
      </Text>

      {(queue?.pendingPayments || []).length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.success, fontWeight: '700', fontSize: Typography.bodySmall.fontSize }}>
            {translate("admin.paymentQueue.noStuckPendingPayments", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        (queue?.pendingPayments || []).map((p) => {
          const reply = providerReplies[p.id];
          return (
            <View key={p.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.primary }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {p.orderNumber || p.id} · {formatTzs(p.amountTzs)}
                </Text>
                <Text style={styles.badgeOrange}>{p.minutesPending}{' '}{translate("common.ui.min")}</Text>
              </View>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {p.provider} · {p.paymentMethod}{' '}{translate("admin.ui.ref")}{' '}{p.merchantReference || p.providerReference || '—'}
              </Text>
              {reply ? (
                <Text style={[styles.replyBox, { color: reply.isError ? colors.error : colors.textPrimary }]}>{translate("admin.ui.selcom")}{reply.outcome}] {reply.reason}
                </Text>
              ) : null}
              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                  disabled={checkingId === p.id}
                  onPress={() => handleCheckSelcom(p.id)}
                >
                  {checkingId === p.id ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.checkWithSelcomNow", isSw ? 'sw' : 'en')}</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.error }]}
                  onPress={() => {
                    setActionError(null);
                    setActiveDecision({
                      paymentId: p.id,
                      decision: 'MARK_FAILED',
                      title: translate("admin.paymentQueue.markPaymentFailed", isSw ? 'sw' : 'en'),
                    });
                  }}
                >
                  <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.markFailed", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                {!p.orderId ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.info }]}
                    onPress={() => {
                      setActionError(null);
                      setActiveDecision({
                        paymentId: p.id,
                        decision: 'ATTACH_TO_ORDER',
                        title: translate("admin.paymentQueue.attachToOrder", isSw ? 'sw' : 'en'),
                      });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.attachToOrder2", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginTop: 8 }]}>
        {translate("admin.paymentQueue.paymentReviewCases", isSw ? 'sw' : 'en', { v0: queue?.reviewCases.length ?? 0 })}
      </Text>

      {(queue?.reviewCases || []).length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.success, fontWeight: '700', fontSize: Typography.bodySmall.fontSize }}>
            {translate("admin.paymentQueue.noOpenPaymentReview", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        (queue?.reviewCases || []).map((c) => {
          const reply = providerReplies[c.paymentId];
          return (
            <View key={c.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.error }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {c.reason} · {formatTzs(c.amountTzs)}
                </Text>
                <Text style={styles.badgeRed}>{c.paymentStatus || 'OPEN'}</Text>
              </View>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{translate("admin.ui.payment")}{' '}{c.paymentId}{' '}{translate("admin.ui.order")}{' '}{c.orderNumber || c.orderId || 'Unattached'}{' '}{translate("admin.ui.ref")}{' '}{c.merchantReference || '—'}
              </Text>
              {reply ? (
                <Text style={[styles.replyBox, { color: reply.isError ? colors.error : colors.textPrimary }]}>{translate("admin.ui.selcom")}{reply.outcome}] {reply.reason}
                </Text>
              ) : null}
              <View style={styles.btnRow}>
                {c.paymentStatus === 'PENDING' ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                    disabled={checkingId === c.paymentId}
                    onPress={() => handleCheckSelcom(c.paymentId)}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.checkWithSelcomNow", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.info }]}
                  onPress={() => {
                    setActionError(null);
                    setActiveDecision({
                      paymentId: c.paymentId,
                      reviewCaseId: c.id,
                      decision: 'ATTACH_TO_ORDER',
                      title: translate("admin.paymentQueue.attachToOrder", isSw ? 'sw' : 'en'),
                    });
                  }}
                >
                  <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.attachToOrder2", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                {c.paymentStatus === 'SUCCESS' ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.error }]}
                    onPress={() => {
                      setActionError(null);
                      setActiveDecision({
                        paymentId: c.paymentId,
                        reviewCaseId: c.id,
                        decision: 'REFUND_DUPLICATE',
                        title: translate("admin.paymentQueue.refundDuplicatePayment", isSw ? 'sw' : 'en'),
                      });
                    }}
                  >
                    <Text style={styles.btnTextLight}>{translate("admin.paymentQueue.refundDuplicate", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      <MoneyActionModal
        visible={Boolean(activeDecision)}
        title={activeDecision?.title || ''}
        language={language}
        showOrderIdField={activeDecision?.decision === 'ATTACH_TO_ORDER'}
        submitting={submitting}
        error={actionError}
        onClose={() => setActiveDecision(null)}
        onSubmit={handleConfirmDecision}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  center: { padding: 24, alignItems: 'center' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800', flex: 1 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  sectionTitle: { fontSize: Typography.caption.fontSize, fontWeight: '800', textTransform: 'uppercase' },
  emptyBox: { borderWidth: 1, borderRadius: 10, padding: 12 },
  card: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', flex: 1 },
  meta: { fontSize: Typography.caption.fontSize },
  badgeOrange: { backgroundColor: Colors.primaryMuted, color: Colors.primary, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeRed: { backgroundColor: Colors.errorLight, color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  replyBox: { fontSize: Typography.caption.fontSize, fontWeight: '700', paddingVertical: 2 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  actionBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnTextLight: { color: Colors.white, fontSize: Typography.caption.fontSize, fontWeight: '800' },
  error: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
