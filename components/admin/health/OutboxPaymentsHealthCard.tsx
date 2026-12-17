import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { OutboxHealthTelemetry, Payments30mTelemetry, NotificationPipelineHealth } from '../../../types/platformSwitches';
import { formatTzs, formatDateTime } from '../../../utils/format';

interface OutboxPaymentsHealthCardProps {
  outbox: OutboxHealthTelemetry;
  payments30m: Payments30mTelemetry;
  edgeFunctionErrorsLastHour: number;
  notificationHealth?: NotificationPipelineHealth | null;
  language?: 'en' | 'sw';
}

export const OutboxPaymentsHealthCard: React.FC<OutboxPaymentsHealthCardProps> = ({
  outbox,
  payments30m,
  edgeFunctionErrorsLastHour,
  notificationHealth,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const kpis = [
    { label: t('adminHealthOutboxPending'), value: outbox.pendingCount, bad: outbox.pendingCount > 25 },
    { label: t('adminHealthOutboxDeadLetter'), value: outbox.deadLetterCount, bad: outbox.deadLetterCount > 0 },
    { label: t('adminHealthSmsFailures'), value: outbox.smsFailuresLastHour, bad: outbox.smsFailuresLastHour > 0 },
    { label: t('adminHealthEdgeErrors'), value: edgeFunctionErrorsLastHour, bad: edgeFunctionErrorsLastHour > 0 },
  ];

  const payBad = payments30m.errorRatePct >= 15;

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.header}>
          <Ionicons name="notifications-outline" size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('adminHealthOutboxTitle')}
          </Text>
        </View>
        <View style={styles.kpiRow}>
          {kpis.map((k) => (
            <View
              key={k.label}
              style={[
                styles.kpiBox,
                {
                  borderColor: k.bad ? colors.danger : colors.border,
                  backgroundColor: k.bad ? colors.dangerSoft : colors.surfaceInteractive,
                },
              ]}
            >
              <Text style={[styles.kpiValue, { color: k.bad ? colors.danger : colors.textPrimary }]}>
                {k.value}
              </Text>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{k.label}</Text>
            </View>
          ))}
        </View>
        {notificationHealth ? (
          <View style={{ marginTop: 10, gap: 4 }}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
              {`Oldest pending: ${notificationHealth.oldestPendingAgeSeconds}s · ${notificationHealth.eventsPerMinute}/min · Dead (24h): ${notificationHealth.deadLetters24h}`}
            </Text>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
              {`Push delivered/accepted (24h): ${notificationHealth.pushDelivered24h}/${notificationHealth.pushAccepted24h} · SMS today: ${notificationHealth.smsSentToday} (${formatTzs(notificationHealth.smsCostTodayTzs)})`}
            </Text>
            {notificationHealth.workerHeartbeat ? (
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                {`Worker: ${notificationHealth.workerHeartbeat.status} (${formatDateTime(notificationHealth.workerHeartbeat.lastHeartbeat, language)})`}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: payBad ? colors.danger : colors.border }]}>
        <View style={styles.header}>
          <Ionicons name="card-outline" size={18} color={payBad ? colors.danger : colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('adminHealthPaymentsTitle')}
          </Text>
        </View>
        <View style={styles.kpiRow}>
          <View style={[styles.kpiBox, { borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>{payments30m.totalAttempts}</Text>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminHealthPaymentsAttempts')}</Text>
          </View>
          <View style={[styles.kpiBox, { borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}>
            <Text style={[styles.kpiValue, { color: payments30m.failedCount > 0 ? colors.danger : colors.textPrimary }]}>
              {payments30m.failedCount}
            </Text>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminHealthPaymentsFailed')}</Text>
          </View>
          <View
            style={[
              styles.kpiBox,
              {
                borderColor: payBad ? colors.danger : colors.border,
                backgroundColor: payBad ? colors.dangerSoft : colors.surfaceInteractive,
              },
            ]}
          >
            <Text style={[styles.kpiValue, { color: payBad ? colors.danger : colors.success }]}>
              {payments30m.errorRatePct}%
            </Text>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminHealthPaymentsRate')}</Text>
          </View>
        </View>

        {payments30m.byMethod.length > 0 && (
          <View style={styles.methodList}>
            {payments30m.byMethod.map((m) => (
              <View key={m.method} style={[styles.methodRow, { borderColor: colors.border }]}>
                <Text style={[styles.methodName, { color: colors.textPrimary }]}>{m.method}</Text>
                <Text style={[styles.methodStat, { color: m.errorRatePct >= 15 ? colors.danger : colors.textSecondary }]}>
                  {m.failedCount}/{m.totalAttempts} ({m.errorRatePct}%)
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiBox: { flex: 1, minWidth: 110, borderWidth: 1, borderRadius: 10, padding: 10, alignItems: 'center' },
  kpiValue: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  kpiLabel: { fontSize: Typography.caption.fontSize, fontWeight: '700', marginTop: 2, textAlign: 'center' },
  methodList: { gap: 6, marginTop: 4 },
  methodRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1 },
  methodName: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  methodStat: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
});
