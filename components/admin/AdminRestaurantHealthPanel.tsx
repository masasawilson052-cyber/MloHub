import { Typography } from '../../theme/typography';
import { Colors } from '../../theme/colors';
import { formatDateTime } from '../../utils/format';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Modal, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { RestaurantHealthRepository } from '../../repositories/restaurantHealth.repository';
import type { AdminHealthBoardRow } from '../../types/restaurantHealth';
import { translate } from '../../i18n/translate';

interface Props {
  language: 'en' | 'sw';
  onSuspend: (restaurantId: string, reason: string) => Promise<void>;
}

const BADGE_STYLE: Record<string, { bg: string; fg: string }> = {
  REVIEW: { bg: Colors.errorLight, fg: Colors.error },
  AT_RISK: { bg: Colors.primaryMuted, fg: Colors.primary },
  WATCH: { bg: Colors.warningLight, fg: Colors.textMuted },
  GOOD: { bg: Colors.successLight, fg: Colors.success },
  INSUFFICIENT_DATA: { bg: Colors.borderLight, fg: Colors.textSecondary },
};

export const AdminRestaurantHealthPanel: React.FC<Props> = ({ language, onSuspend }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [rows, setRows] = useState<AdminHealthBoardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<AdminHealthBoardRow | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await RestaurantHealthRepository.getAdminHealthBoard();
      setRows(data);
    } catch (e: any) {
      setError(e?.message || 'Failed to load health board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleConfirmSuspend = async () => {
    if (!suspendTarget || suspendReason.trim().length < 5) return;
    setSubmitting(true);
    try {
      await onSuspend(suspendTarget.restaurantId, suspendReason.trim());
      setSuspendTarget(null);
      setSuspendReason('');
      await load();
    } catch (e: any) {
      setError(e?.message || 'Suspend failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && rows.length === 0) {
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
          {translate("admin.adminRestaurantHealth.restaurantHealthTableSorted", isSw ? 'sw' : 'en')}
        </Text>
        <TouchableOpacity style={[styles.refreshBtn, { borderColor: colors.border }]} onPress={load}>
          <Ionicons name="refresh" size={14} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: Typography.caption.fontSize, fontWeight: '800' }}>{translate("admin.adminRestaurantHealth.refresh", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.err}>{error}</Text> : null}

      {rows.map((r) => {
        const st = BADGE_STYLE[r.level] || BADGE_STYLE.INSUFFICIENT_DATA;
        const expanded = expandedId === r.restaurantId;
        const trendIcon =
          r.trend === 'WORSENING' ? 'arrow-up' : r.trend === 'IMPROVING' ? 'arrow-down' : 'remove';
        const trendColor =
          r.trend === 'WORSENING' ? colors.error : r.trend === 'IMPROVING' ? colors.success : colors.textMuted;

        return (
          <View
            key={r.restaurantId}
            style={[styles.card, { backgroundColor: colors.card, borderColor: r.level === 'REVIEW' ? colors.error : colors.border }]}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: colors.textPrimary }]}>{r.restaurantName}</Text>
                  <Ionicons name={trendIcon} size={15} color={trendColor} />
                  {r.boostSuppressed ? (
                    <Text style={styles.boostTag}>{translate("admin.adminRestaurantHealth.boostPaused", isSw ? 'sw' : 'en')}</Text>
                  ) : null}
                </View>
                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                  {translate("admin.adminRestaurantHealth.orders", isSw ? 'sw' : 'en')}: {r.paidOrdersCount}{' '}{translate("admin.ui.ops")}{' '}{r.operationsIssueRatePct}{translate("admin.ui.cancel")}{' '}{r.avoidableCancelRatePct}{translate("admin.ui.wrongMiss")}{' '}{r.wrongMissingRatePct}{translate("admin.ui.late")}{' '}{r.lateReadyRatePct}{translate("admin.ui.down")}{' '}{r.downtimeRatePct}%
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{r.level}</Text>
              </View>
            </View>

            {r.ownerReplyNote ? (
              <Text style={styles.replyNote}>
                {translate("admin.adminRestaurantHealth.ownerReply", isSw ? 'sw' : 'en')}
                {r.ownerReplyNote}
              </Text>
            ) : null}

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.ghostBtn, { borderColor: colors.border }]}
                onPress={() => setExpandedId(expanded ? null : r.restaurantId)}
              >
                <Text style={{ color: colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>
                  {expanded
                    ? (translate("admin.adminRestaurantHealth.hideTimeline", isSw ? 'sw' : 'en'))
                    : `${translate("admin.adminRestaurantHealth.warningsTimeline", isSw ? 'sw' : 'en')} (${r.events.length})`}
                </Text>
              </TouchableOpacity>
              {r.level === 'REVIEW' && r.verificationStatus !== 'SUSPENDED' ? (
                <TouchableOpacity
                  style={styles.suspendBtn}
                  onPress={() => {
                    setSuspendReason('');
                    setSuspendTarget(r);
                  }}
                >
                  <Text style={styles.suspendText}>{translate("admin.adminRestaurantHealth.suspendAdminOnly", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {expanded ? (
              <View style={[styles.timeline, { borderColor: colors.border }]}>
                {r.events.length === 0 ? (
                  <Text style={{ color: colors.textMuted, fontSize: Typography.caption.fontSize }}>
                    {translate("admin.adminRestaurantHealth.noWarningsSentYet", isSw ? 'sw' : 'en')}
                  </Text>
                ) : (
                  r.events.map((e) => (
                    <Text key={e.id} style={[styles.eventLine, { color: colors.textSecondary }]}>
                      • {formatDateTime(e.createdAt, 'en')} [{e.eventType}] — {isSw ? e.messageSw : e.messageEn}
                    </Text>
                  ))
                )}
              </View>
            ) : null}
          </View>
        );
      })}

      <Modal visible={Boolean(suspendTarget)} transparent animationType="fade" onRequestClose={() => setSuspendTarget(null)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.name, { color: colors.textPrimary }]}>
              {translate("admin.adminRestaurantHealth.suspend", isSw ? 'sw' : 'en', { v0: suspendTarget?.restaurantName })}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={translate("admin.adminRestaurantHealth.suspensionReasonMin5", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
              value={suspendReason}
              onChangeText={setSuspendReason}
              multiline
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.ghostBtn, { borderColor: colors.border }]} onPress={() => setSuspendTarget(null)}>
                <Text style={{ color: colors.textPrimary }}>{translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.suspendBtn, { opacity: suspendReason.trim().length >= 5 && !submitting ? 1 : 0.45 }]}
                disabled={suspendReason.trim().length < 5 || submitting}
                onPress={handleConfirmSuspend}
              >
                <Text style={styles.suspendText}>{translate("admin.adminRestaurantHealth.confirmSuspend", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10, paddingBottom: 32 },
  center: { padding: 32, alignItems: 'center' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800', flex: 1 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  card: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  boostTag: { backgroundColor: Colors.errorLight, color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999 },
  meta: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  replyNote: { backgroundColor: Colors.infoLight, color: Colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700', padding: 8, borderRadius: 8 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ghostBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  suspendBtn: { backgroundColor: Colors.error, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  suspendText: { color: Colors.white, fontSize: Typography.caption.fontSize, fontWeight: '800' },
  timeline: { borderTopWidth: 1, paddingTop: 8, gap: 4 },
  eventLine: { fontSize: Typography.caption.fontSize },
  err: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 10, maxWidth: 440, width: '100%', alignSelf: 'center' },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 72, fontSize: Typography.bodySmall.fontSize, textAlignVertical: 'top' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
