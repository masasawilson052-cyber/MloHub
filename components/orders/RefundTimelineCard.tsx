import { Typography } from '../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatTzs } from '../../utils/formatters';
import type { CustomerOrderRefundTimeline } from '../../types/moneyControl';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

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
      label: translate("customer.refundTimeline.requested", isSw ? 'sw' : 'en'),
      time: formatDarTime(refund?.requestedAt),
      done: true,
      active: !isFailed && rank === 0,
    },
    {
      key: 'approved',
      label: translate("customer.refundTimeline.approved", isSw ? 'sw' : 'en'),
      time: formatDarTime(refund?.approvedAt),
      done: !isFailed && rank >= 1,
      active: !isFailed && rank === 1,
    },
    {
      key: 'sent',
      label: translate("customer.refundTimeline.sentToProvider", isSw ? 'sw' : 'en'),
      time: formatDarTime(refund?.sentToProviderAt),
      done: !isFailed && rank >= 2,
      active: !isFailed && rank === 2,
    },
    {
      key: 'confirmed',
      label: isFailed
        ? translate("customer.refundTimeline.failedOurTeamIs", isSw ? 'sw' : 'en')
        : translate("customer.refundTimeline.confirmedByProvider", isSw ? 'sw' : 'en'),
      time: formatDarTime(refund?.confirmedAt),
      done: isConfirmed,
      active: isConfirmed || isFailed,
      failed: isFailed,
    },
  ];

  const plainNote = isConfirmed
    ? translate("customer.refundTimeline.yourMoneyHasBeen", isSw ? 'sw' : 'en', { v0: refund?.providerRefundReference ? ` Kumb: ${refund.providerRefundReference}` : '', v1: refund?.providerRefundReference ? ` Ref: ${refund.providerRefundReference}` : '' })
    : isFailed
    ? translate("customer.refundTimeline.theRefundFailedTo", isSw ? 'sw' : 'en')
    : translate("customer.refundTimeline.usuallyArrivesWithinHours", isSw ? 'sw' : 'en', { v0: etaHours });

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Icon name="creditCard" size={16} color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate("customer.refundTimeline.refundTracking", isSw ? 'sw' : 'en')}
          </Text>
        </View>
        <Text style={[styles.amount, { color: colors.primary }]}>{formatTzs(amountTzs)}</Text>
      </View>

      <View style={styles.steps}>
        {steps.map((s, idx) => {
          const dotColor = s.failed
            ? colors.error
            : s.done
            ? colors.success
            : s.active
            ? colors.primary
            : colors.border;
          return (
            <View key={s.key} style={styles.stepRow}>
              <View style={styles.rail}>
                <View style={[styles.dot, { backgroundColor: dotColor }]}>
                  <Icon
                    name={resolveIconName(String(s.failed ? 'alert' : s.done ? 'checkmark' : 'ellipse'))}
                    size={10}
                    color={colors.white}
                  />
                </View>
                {idx < steps.length - 1 ? (
                  <View style={[styles.line, { backgroundColor: s.done ? colors.success : colors.border }]} />
                ) : null}
              </View>
              <View style={styles.stepBody}>
                <Text
                  style={[
                    styles.stepLabel,
                    { color: s.failed ? colors.error : s.done || s.active ? colors.textPrimary : colors.textMuted },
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

      <Text style={[styles.note, { color: isFailed ? colors.error : colors.textSecondary }]}>
        {plainNote}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  amount: { fontSize: Typography.bodySmall.fontSize, fontWeight: '900' },
  steps: { gap: 2 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  rail: { alignItems: 'center', width: 18 },
  dot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  line: { width: 2, height: 16, marginVertical: 2 },
  stepBody: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6 },
  stepLabel: { fontSize: Typography.caption.fontSize, fontWeight: '700', flex: 1 },
  stepTime: { fontSize: Typography.caption.fontSize },
  note: { fontSize: Typography.caption.fontSize, lineHeight: 17 },
});
