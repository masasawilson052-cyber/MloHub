import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatTzs } from '../../utils/formatters';
import type { CustomerOrderRefundTimeline } from '../../types/moneyControl';

interface Props {
  refund: CustomerOrderRefundTimeline | null;
  fallbackAmountTzs: number;
  language: 'en' | 'sw';
}

const STEP_RANK: Record<string, number> = {
  REQUESTED: 0,
  UNDER_REVIEW: 0,
  APPROVED: 1,
  PROVIDER_PROCESSING: 2,
  REFUNDED: 3,
  PARTIALLY_REFUNDED: 3,
};

export const RefundTimelineCard: React.FC<Props> = ({ refund, fallbackAmountTzs, language }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const status = (refund?.status || 'REQUESTED').toUpperCase();
  const isFailed = status === 'FAILED' || status === 'MANUAL_ACTION_REQUIRED' || status === 'REJECTED';
  const isConfirmed = status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED';
  const rank = STEP_RANK[status] ?? 0;
  const amountTzs = refund?.amountTzs || fallbackAmountTzs;
  const etaHours = refund?.expectedArrivalHours ?? 24;

  const steps = [
    {
      key: 'requested',
      label: isSw ? 'Imeombwa' : 'Requested',
      time: formatDarTime(refund?.requestedAt),
      done: true,
      active: !isFailed && rank === 0,
    },
    {
      key: 'approved',
      label: isSw ? 'Imeidhinishwa' : 'Approved',
      time: formatDarTime(refund?.approvedAt),
      done: !isFailed && rank >= 1,
      active: !isFailed && rank === 1,
    },
    {
      key: 'sent',
      label: isSw ? 'Imetumwa kwa mtoa huduma' : 'Sent to provider',
      time: formatDarTime(refund?.sentToProviderAt),
      done: !isFailed && rank >= 2,
      active: !isFailed && rank === 2,
    },
    {
      key: 'confirmed',
      label: isFailed
        ? isSw ? 'Imeshindikana — timu yetu inashughulikia' : 'Failed — our team is resolving'
        : isSw ? 'Imethibitishwa na mtoa huduma' : 'Confirmed by provider',
      time: formatDarTime(refund?.confirmedAt),
      done: isConfirmed,
      active: isConfirmed || isFailed,
      failed: isFailed,
    },
  ];

  const plainNote = isConfirmed
    ? isSw
      ? `Pesa yako imethibitishwa na kutumwa.${refund?.providerRefundReference ? ` Kumb: ${refund.providerRefundReference}` : ''}`
      : `Your money has been confirmed and sent.${refund?.providerRefundReference ? ` Ref: ${refund.providerRefundReference}` : ''}`
    : isFailed
    ? isSw
      ? 'Rejesho lilishindikana. Timu ya MloHub itawasiliana nawe kutuma pesa kwenye namba yako.'
      : 'The refund failed to deliver. MloHub support is working to resend your money.'
    : isSw
    ? `Kawaida pesa hufika ndani ya saa ${etaHours}. Utapokea SMS ikithibitishwa.`
    : `Usually arrives within ${etaHours} hours. You will receive an SMS once confirmed.`;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="card-outline" size={16} color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {isSw ? 'Ufuatiliaji wa Rejesho' : 'Refund Tracking'}
          </Text>
        </View>
        <Text style={[styles.amount, { color: colors.primary }]}>{formatTzs(amountTzs)}</Text>
      </View>

      <View style={styles.steps}>
        {steps.map((s, idx) => {
          const dotColor = s.failed
            ? '#DC2626'
            : s.done
            ? '#16A34A'
            : s.active
            ? colors.primary
            : colors.border;
          return (
            <View key={s.key} style={styles.stepRow}>
              <View style={styles.rail}>
                <View style={[styles.dot, { backgroundColor: dotColor }]}>
                  <Ionicons
                    name={s.failed ? 'alert' : s.done ? 'checkmark' : 'ellipse'}
                    size={10}
                    color="#FFFFFF"
                  />
                </View>
                {idx < steps.length - 1 ? (
                  <View style={[styles.line, { backgroundColor: s.done ? '#16A34A' : colors.border }]} />
                ) : null}
              </View>
              <View style={styles.stepBody}>
                <Text
                  style={[
                    styles.stepLabel,
                    { color: s.failed ? '#DC2626' : s.done || s.active ? colors.textPrimary : colors.textMuted },
                  ]}
                >
                  {s.label}
                </Text>
                {s.time ? <Text style={[styles.stepTime, { color: colors.textSecondary }]}>{s.time}</Text> : null}
              </View>
            </View>
          );
        })}
      </View>

      <Text style={[styles.note, { color: isFailed ? '#DC2626' : colors.textSecondary }]}>
        {plainNote}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 13, fontWeight: '800' },
  amount: { fontSize: 14, fontWeight: '900' },
  steps: { gap: 2 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  rail: { alignItems: 'center', width: 18 },
  dot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  line: { width: 2, height: 16, marginVertical: 2 },
  stepBody: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6 },
  stepLabel: { fontSize: 12, fontWeight: '700', flex: 1 },
  stepTime: { fontSize: 11 },
  note: { fontSize: 12, lineHeight: 17 },
});
