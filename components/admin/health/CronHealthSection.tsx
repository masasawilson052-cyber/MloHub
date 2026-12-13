import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import {
  CronHealthItem,
  CronSummaryTelemetry,
  OutboxHttpTelemetry,
} from '../../../types/platformSwitches';
import { translate } from '../../../i18n/translate';

interface CronHealthSectionProps {
  crons: CronHealthItem[];
  summary?: CronSummaryTelemetry;
  outboxHttp?: OutboxHttpTelemetry;
}

export const CronHealthSection: React.FC<CronHealthSectionProps> = ({
  crons,
  summary,
  outboxHttp,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';

  const expected = summary?.expected ?? crons.length;
  const scheduled =
    summary?.scheduled ?? crons.filter((c) => c.status !== 'NOT_SCHEDULED').length;
  const allScheduled = expected > 0 && scheduled >= expected;

  const httpStatus = outboxHttp?.lastStatusCode ?? null;
  const httpOk = httpStatus !== null && httpStatus >= 200 && httpStatus < 300;
  const httpIs401 = httpStatus === 401;
  const httpFail = (httpStatus !== null && httpStatus >= 400) || (outboxHttp?.failures1h ?? 0) > 0;

  const checklist: { key: string; label: string; ok: boolean; value: string; fix: string }[] = [
    {
      key: 'pg_cron',
      label: t('adminHealthCheckPgCron'),
      ok: Boolean(summary?.pgCronInstalled),
      value: summary?.pgCronInstalled ? t('adminHealthOk') : t('adminHealthMissing'),
      fix: t('adminHealthFixPgCron'),
    },
    {
      key: 'pg_net',
      label: t('adminHealthCheckPgNet'),
      ok: Boolean(summary?.pgNetInstalled),
      value: summary?.pgNetInstalled ? t('adminHealthOk') : t('adminHealthMissing'),
      fix: t('adminHealthFixPgNet'),
    },
    {
      key: 'vault_url',
      label: t('adminHealthCheckVaultUrl'),
      ok: Boolean(summary?.vault.PROJECT_URL),
      value: summary?.vault.PROJECT_URL ? t('adminHealthOk') : t('adminHealthMissing'),
      fix: t('adminHealthFixVaultUrl'),
    },
    {
      key: 'vault_secret',
      label: t('adminHealthCheckVaultSecret'),
      ok: Boolean(summary?.vault.NOTIFICATION_WORKER_SECRET),
      value: summary?.vault.NOTIFICATION_WORKER_SECRET ? t('adminHealthOk') : t('adminHealthMissing'),
      fix: t('adminHealthFixVaultSecret'),
    },
    {
      key: 'outbox_http',
      label: t('adminHealthCheckOutboxHttp'),
      ok: httpOk || (!httpFail && httpStatus === null),
      value: httpStatus !== null ? `HTTP ${httpStatus}` : t('adminHealthOutboxHttpNoRuns'),
      fix: httpIs401 ? t('adminHealthFixOutboxHttp401') : t('adminHealthFixOutboxHttpErr'),
    },
  ];

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="time-outline" size={18} color={allScheduled ? colors.primary : colors.danger} />
          <Text style={[styles.title, { color: allScheduled ? colors.textPrimary : colors.danger }]}>
            {`${t('adminHealthScheduledHeadline')}: ${scheduled} ${t('adminHealthOf')} ${expected}`}
          </Text>
        </View>
      </View>

      {summary && (
        <View style={[styles.checklistBox, { backgroundColor: colors.surfaceInteractive, borderColor: colors.border }]}>
          <Text style={[styles.checklistTitle, { color: colors.textSecondary }]}>
            {t('adminHealthPrereqsTitle')}
          </Text>
          {checklist.map((item) => (
            <View key={item.key} style={styles.checkItem}>
              <View style={styles.checkTop}>
                <Text style={[styles.checkLabel, { color: colors.textPrimary }]}>{item.label}</Text>
                <View style={[styles.badge, { backgroundColor: item.ok ? colors.successSoft : colors.dangerSoft }]}>
                  <Text style={[styles.badgeText, { color: item.ok ? colors.success : colors.danger }]}>
                    {item.value}
                  </Text>
                </View>
              </View>
              {!item.ok && (
                <Text style={[styles.fixText, { color: colors.danger }]}>{item.fix}</Text>
              )}
            </View>
          ))}
        </View>
      )}

      {crons.map((c) => {
        const isNotScheduled = c.status === 'NOT_SCHEDULED';
        const isRed = c.status === 'RED' || isNotScheduled;
        const isAmber = c.status === 'AMBER';
        const badgeBg = isRed ? colors.dangerSoft : isAmber ? colors.warningSoft : colors.successSoft;
        const badgeFg = isRed ? colors.danger : isAmber ? colors.warning : colors.success;
        const statusLabel = isNotScheduled
          ? t('adminHealthCronNotScheduled')
          : isRed
          ? t('adminHealthCronMissedRed')
          : isAmber
          ? t('adminHealthCronMissedAmber')
          : t('adminHealthCronHealthy');

        return (
          <View
            key={c.jobName}
            style={[
              styles.row,
              {
                borderColor: isRed ? colors.danger : colors.border,
                backgroundColor: isRed ? colors.dangerSoft : colors.surfaceInteractive,
              },
            ]}
          >
            <View style={styles.rowTop}>
              <Text style={[styles.jobLabel, { color: colors.textPrimary }]}>
                {isSw ? c.labelSw : c.labelEn}
              </Text>
              <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                <Text style={[styles.badgeText, { color: badgeFg }]}>{statusLabel}</Text>
              </View>
            </View>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {c.lastSuccessAt
                ? `${translate("admin.cronHealth.lastSuccess", isSw ? 'sw' : 'en')}: ${formatDateTime(c.lastSuccessAt, 'en')}`
                : t('adminHealthCronNever')}
              {c.missedRuns > 0 ? ` • ${translate("admin.cronHealth.missed", isSw ? 'sw' : 'en')}: ${c.missedRuns}` : ''}
            </Text>
            {c.lastError ? (
              <Text style={[styles.err, { color: colors.danger }]} numberOfLines={2}>
                {c.lastError}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  checklistBox: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 },
  checklistTitle: { fontSize: Typography.caption.fontSize, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  checkItem: { gap: 3 },
  checkTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  checkLabel: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', flex: 1 },
  fixText: { fontSize: Typography.caption.fontSize, fontWeight: '600', lineHeight: 16 },
  row: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  jobLabel: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  meta: { fontSize: Typography.caption.fontSize },
  err: { fontSize: Typography.caption.fontSize, fontWeight: '600' },
});
