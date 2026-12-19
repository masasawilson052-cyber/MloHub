import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { supabase } from '../../../lib/supabase';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';

type SloWindow = '1h' | '24h' | '7d' | '30d';

interface SloTarget {
  slo_key: string;
  label_en: string;
  label_sw: string;
  unit: string;
  value: number | null;
  target: number;
  comparator: string;
  status: 'green' | 'amber' | 'red';
  error_budget_left_pct: number;
  sample_count: number;
  has_data: boolean;
}

interface SloWindowData {
  sentry_configured: boolean;
  targets: SloTarget[];
}

export const SloHealthCard: React.FC<{ language: 'en' | 'sw' }> = ({ language }) => {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Partial<Record<SloWindow, SloWindowData>>>({});

  const loadSlos = useCallback(async () => {
    setLoading(true);
    try {
      const wins: SloWindow[] = ['1h', '24h', '7d', '30d'];
      const results = await Promise.all(
        wins.map((w) => supabase.rpc('slo_status', { p_window: w }))
      );
      const next: Partial<Record<SloWindow, SloWindowData>> = {};
      wins.forEach((w, idx) => {
        if (!results[idx].error && results[idx].data) {
          next[w] = results[idx].data as SloWindowData;
        }
      });
      setData(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSlos();
  }, [loadSlos]);

  const d30 = data['30d'];
  const targets = d30?.targets ?? [];
  const sentryConfigured = d30?.sentry_configured ?? false;

  const badgeColor = (s: 'green' | 'amber' | 'red') =>
    s === 'red' ? colors.danger : s === 'amber' ? colors.warning : colors.success;

  const fmtVal = (t?: SloTarget) => {
    if (!t || !t.has_data || t.value == null) return '—';
    return `${t.value}${t.unit}`;
  };

  const findTarget = (w: SloWindow, key: string) =>
    data[w]?.targets?.find((x) => x.slo_key === key);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate('admin.health.slo.title', language)}
        </Text>
        {!sentryConfigured && (
          <TouchableOpacity onPress={() => void Linking.openURL('https://sentry.io')}>
            <Text style={[styles.link, { color: colors.primary }]}>
              {translate('admin.health.slo.openSentry', language)}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {loading && targets.length === 0 ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        targets.map((t30) => {
          const t1h = findTarget('1h', t30.slo_key);
          const t24h = findTarget('24h', t30.slo_key);
          const t7d = findTarget('7d', t30.slo_key);
          const label = translate(`admin.health.slo.target.${t30.slo_key}` as any, language);
          const isExternal = t30.slo_key === 'crash_free_sessions' || t30.slo_key === 'edge_5xx_rate';

          return (
            <View key={t30.slo_key} style={[styles.row, { borderTopColor: colors.border }]}>
              <View style={styles.topRow}>
                <View style={styles.flex}>
                  <Text style={[styles.name, { color: colors.textPrimary }]}>{label}</Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>
                    {`${translate('admin.health.slo.targetLabel', language)}: ${t30.comparator} ${t30.target}${t30.unit}`}
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: badgeColor(t30.status) }]}>
                  <Text style={[styles.badgeText, { color: colors.onPrimary }]}>
                    {t30.status.toUpperCase()}
                  </Text>
                </View>
              </View>

              {isExternal && !t30.has_data && !sentryConfigured ? (
                <TouchableOpacity onPress={() => void Linking.openURL('https://sentry.io')}>
                  <Text style={[styles.meta, { color: colors.primary }]}>
                    {translate('admin.health.slo.sentryTokenMissing', language)}
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.windowsRow}>
                  <Text style={[styles.winText, { color: colors.textSecondary }]}>{`1h: ${fmtVal(t1h)}`}</Text>
                  <Text style={[styles.winText, { color: colors.textSecondary }]}>{`24h: ${fmtVal(t24h)}`}</Text>
                  <Text style={[styles.winText, { color: colors.textSecondary }]}>{`7d: ${fmtVal(t7d)}`}</Text>
                  <Text style={[styles.winText, { color: colors.textPrimary, fontWeight: '700' }]}>
                    {`${translate('admin.health.slo.budgetLeft', language)}: ${t30.error_budget_left_pct}%`}
                  </Text>
                </View>
              )}
            </View>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  link: { fontSize: Typography.caption.fontSize, fontWeight: '700', textDecorationLine: 'underline' },
  row: { borderTopWidth: 1, paddingTop: 8, gap: 6 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  name: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  meta: { fontSize: Typography.caption.fontSize },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  windowsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  winText: { fontSize: Typography.caption.fontSize },
});
