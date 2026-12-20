import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

interface PilotDashboardMetrics {
  days: number;
  pilot_restaurants_count: number;
  orders_total: number;
  completed_orders: number;
  orders_per_day: number;
  acceptance_median_seconds: number | null;
  cancellations_by_reason: Array<{ reason_code: string; count: number }>;
  handoff_verified_pct: number;
  sms_escalations_count: number;
  avg_rating: number | null;
  open_support_cases_count: number;
  client_errors_24h: number;
}

export const AdminPilotDashboardPanel: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [days, setDays] = useState<7 | 21>(7);
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<PilotDashboardMetrics | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('get_admin_pilot_dashboard_secure', {
        p_days: days,
      });
      if (!error && data) {
        setMetrics(data as PilotDashboardMetrics);
      }
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !metrics) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('admin.pilot.title')}
        </Text>
        <View style={styles.pills}>
          {([7, 21] as const).map((d) => (
            <TouchableOpacity
              key={d}
              accessibilityRole="button"
              style={[
                styles.pill,
                {
                  borderColor: days === d ? colors.primary : colors.border,
                  backgroundColor: days === d ? colors.primarySoft : colors.card,
                },
              ]}
              onPress={() => setDays(d)}
            >
              <Text style={[styles.pillText, { color: days === d ? colors.primary : colors.textPrimary }]}>
                {t('admin.pilot.daysLabel', { days: d })}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {metrics ? (
        <View style={styles.grid}>
          <MetricCard colors={colors} label={t('admin.pilot.restaurants')} value={String(metrics.pilot_restaurants_count)} />
          <MetricCard colors={colors} label={t('admin.pilot.ordersPerDay')} value={`${metrics.orders_per_day} (${metrics.orders_total})`} />
          <MetricCard
            colors={colors}
            label={t('admin.pilot.acceptMedian')}
            value={metrics.acceptance_median_seconds != null ? `${metrics.acceptance_median_seconds}s` : '—'}
          />
          <MetricCard colors={colors} label={t('admin.pilot.handoffPct')} value={`${metrics.handoff_verified_pct}%`} />
          <MetricCard colors={colors} label={t('admin.pilot.smsEscalations')} value={String(metrics.sms_escalations_count)} />
          <MetricCard colors={colors} label={t('admin.pilot.avgRating')} value={metrics.avg_rating != null ? String(metrics.avg_rating) : '—'} />
          <MetricCard colors={colors} label={t('admin.pilot.openCases')} value={String(metrics.open_support_cases_count)} />
          <MetricCard colors={colors} label={t('admin.pilot.errors24h')} value={String(metrics.client_errors_24h)} />
        </View>
      ) : null}

      {metrics && metrics.cancellations_by_reason.length > 0 ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('admin.pilot.cancellationsTitle')}
          </Text>
          {metrics.cancellations_by_reason.map((c) => (
            <View key={c.reason_code} style={styles.cancelRow}>
              <Text style={[styles.cancelReason, { color: colors.textSecondary }]}>{c.reason_code}</Text>
              <Text style={[styles.cancelCount, { color: colors.textPrimary }]}>{c.count}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
};

const MetricCard: React.FC<{ colors: any; label: string; value: string }> = ({ colors, label, value }) => (
  <View style={[styles.metricBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
    <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>{label}</Text>
    <Text style={[styles.metricValue, { color: colors.textPrimary }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  content: { padding: Spacing.md, gap: Spacing.md },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  title: { ...Typography.heading3, fontWeight: '700' },
  pills: { flexDirection: 'row', gap: 8 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  pillText: { ...Typography.caption, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricBox: { minWidth: 150, flex: 1, padding: 14, borderRadius: 12, borderWidth: 1, gap: 4 },
  metricLabel: { ...Typography.caption },
  metricValue: { ...Typography.heading3, fontWeight: '800' },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 8 },
  sectionTitle: { ...Typography.bodySmall, fontWeight: '700' },
  cancelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  cancelReason: { ...Typography.caption },
  cancelCount: { ...Typography.caption, fontWeight: '700' },
});
