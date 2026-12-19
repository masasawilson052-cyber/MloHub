import { Typography } from '../../theme/typography';
import { formatDateTime } from '../../utils/format';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  AdminSystemHealthService,
  PlatformHealthReport,
  SubsystemStatus,
} from '../../services/AdminSystemHealthService';
import { CronHealthSection } from './health/CronHealthSection';
import { OutboxPaymentsHealthCard } from './health/OutboxPaymentsHealthCard';
import { ClientErrorsHealthCard } from './health/ClientErrorsHealthCard';
import { SloHealthCard } from './health/SloHealthCard';
import { formatBuildStampLine, getBuildInfo } from '../../lib/buildInfo';
import { translate } from '../../i18n/translate';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { UserRole } from '../../types/auth';
import { captureMonitoringException } from '../../lib/monitoring';

interface SystemHealthProps {
  language?: 'en' | 'sw';
}

export const SystemHealth: React.FC<SystemHealthProps> = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();
  const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  const isSuperAdmin =
    user?.role === UserRole.SUPER_ADMIN ||
    (Array.isArray(user?.roles) && user.roles.includes(UserRole.SUPER_ADMIN));
  const showTestErrorButton = isSuperAdmin && appEnv !== 'production';
  const buildStamp = formatBuildStampLine(getBuildInfo(), language === 'sw' ? 'sw' : 'en');
  const [report, setReport] = useState<PlatformHealthReport | null>(null);
  const [loading, setLoading] = useState(true);

  const runProbe = useCallback(async () => {
    setLoading(true);
    try {
      const data = await AdminSystemHealthService.checkHealth();
      setReport(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runProbe();
  }, [runProbe]);

  const statusColor = (status: SubsystemStatus) => {
    if (status === 'HEALTHY') return colors.success;
    if (status === 'DOWN') return colors.danger;
    if (status === 'DEGRADED') return colors.warning;
    return colors.textSecondary;
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('adminHealthTitle')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {t('adminHealthSubtitle')}
          </Text>
          <Text style={[styles.checkedAt, { color: colors.textMuted, marginTop: 3 }]}>
            {`${t('adminHealthBuildLabel')}: ${buildStamp}`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          {showTestErrorButton ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.refreshBtn, { backgroundColor: colors.danger }]}
              onPress={() => {
                captureMonitoringException(new Error('P8-2 staging Sentry test error'), {
                  source: 'admin_system_health_test_button',
                });
                showToast(translate('admin.health.testErrorSent', language === 'sw' ? 'sw' : 'en'), 'info');
              }}
            >
              <Ionicons name="bug-outline" size={16} color={colors.onPrimary} />
              <Text style={styles.refreshText}>
                {translate('admin.health.sendTestError', language === 'sw' ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            disabled={loading}
            style={[styles.refreshBtn, { backgroundColor: colors.primary }]}
            onPress={runProbe}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Ionicons name="refresh" size={16} color={colors.onPrimary} />
            )}
            <Text style={styles.refreshText}>{t('adminHealthRunCheck')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading && !report ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : report ? (
        <>
          <View
            style={[
              styles.overallBanner,
              {
                borderColor: statusColor(report.overallStatus),
                backgroundColor:
                  report.overallStatus === 'DOWN'
                    ? colors.dangerSoft
                    : report.overallStatus === 'HEALTHY'
                    ? colors.successSoft
                    : colors.warningSoft,
              },
            ]}
          >
            <Text style={[styles.overallText, { color: statusColor(report.overallStatus) }]}>
              {report.overallStatus}
            </Text>
            <Text style={[styles.checkedAt, { color: colors.textSecondary }]}>
              {formatDateTime(report.checkedAt, 'en')}
            </Text>
          </View>

          {report.telemetry && (
            <>
              <CronHealthSection
                crons={report.telemetry.crons}
                summary={report.telemetry.cronSummary}
                outboxHttp={report.telemetry.outboxHttp}
              />
              <OutboxPaymentsHealthCard
                outbox={report.telemetry.outbox}
                payments30m={report.telemetry.payments30m}
                edgeFunctionErrorsLastHour={report.edgeFunctionErrorsLastHour || 0}
                notificationHealth={report.telemetry.notificationHealth}
                language={language === 'sw' ? 'sw' : 'en'}
              />
              <ClientErrorsHealthCard
                total24h={report.telemetry.clientErrors24hTotal}
                topErrors={report.telemetry.topClientErrors24h}
              />
              <SloHealthCard language={language === 'sw' ? 'sw' : 'en'} />
            </>
          )}

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
              {t('adminHealthSubsystemsTitle')}
            </Text>
            {report.checks.map((chk) => (
              <View key={chk.name} style={[styles.checkRow, { borderColor: colors.border }]}>
                <View style={styles.flex}>
                  <Text style={[styles.checkName, { color: colors.textPrimary }]}>{chk.name}</Text>
                  <Text style={[styles.checkMsg, { color: colors.textSecondary }]}>{chk.message}</Text>
                </View>
                <Text style={[styles.checkStatus, { color: statusColor(chk.status) }]}>
                  {chk.status}
                  {chk.latencyMs != null ? ` (${chk.latencyMs}ms)` : ''}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 180 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  subtitle: { fontSize: Typography.bodySmall.fontSize, marginTop: 2, lineHeight: 18 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8 },
  refreshText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  center: { padding: 40, alignItems: 'center' },
  overallBanner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 10, padding: 12 },
  overallText: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  checkedAt: { fontSize: Typography.caption.fontSize },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  cardTitle: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8, borderTopWidth: 1 },
  checkName: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  checkMsg: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  checkStatus: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
