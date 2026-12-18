import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';

interface FunnelTotals {
  home_view: number;
  restaurant_view: number;
  add_to_cart: number;
  checkout_start: number;
  order_submit: number;
  order_created: number;
  payment_confirmed: number;
  order_accepted: number;
  order_completed: number;
}

interface WebVitalDayRow {
  day_eat: string;
  lcp_p75_ms: number | null;
  inp_p75_ms: number | null;
  cls_p75: number | null;
  samples: number;
}

const STAGES: Array<{ key: keyof FunnelTotals; labels: { en: string; sw: string } }> = [
  { key: 'home_view', labels: { en: 'Home View', sw: 'Kutazama Mwanzo' } },
  { key: 'restaurant_view', labels: { en: 'Restaurant View', sw: 'Kutazama Mgahawa' } },
  { key: 'add_to_cart', labels: { en: 'Add to Cart', sw: 'Kuongeza Kikapuni' } },
  { key: 'checkout_start', labels: { en: 'Checkout Start', sw: 'Kuanza Malipo' } },
  { key: 'order_submit', labels: { en: 'Order Submit', sw: 'Kutuma Oda' } },
  { key: 'order_created', labels: { en: 'Order Created', sw: 'Oda Imeundwa' } },
  { key: 'payment_confirmed', labels: { en: 'Payment Confirmed', sw: 'Malipo Yamethibitishwa' } },
  { key: 'order_accepted', labels: { en: 'Order Accepted', sw: 'Oda Imekubaliwa' } },
  { key: 'order_completed', labels: { en: 'Order Completed', sw: 'Oda Imekamilika' } },
];

export const AdminFunnelPanel: React.FC<{ language?: 'en' | 'sw' }> = ({ language = 'en' }) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [platformFilter, setPlatformFilter] = useState<'ALL' | 'web' | 'ios' | 'android'>('ALL');
  const [restaurantFilter, setRestaurantFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<FunnelTotals | null>(null);
  const [webVitals, setWebVitals] = useState<WebVitalDayRow[]>([]);

  const loadFunnel = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setError('Supabase not configured');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const toDate = new Date();
      const fromDate = new Date(toDate.getTime() - (days - 1) * 86400 * 1000);
      const fromStr = fromDate.toISOString().slice(0, 10);
      const toStr = toDate.toISOString().slice(0, 10);
      const [{ data, error: rpcErr }, { data: vitalsData }] = await Promise.all([
        supabase.rpc('admin_get_funnel_daily_secure', {
          p_from: fromStr,
          p_to: toStr,
          p_platform: platformFilter === 'ALL' ? null : platformFilter,
          p_restaurant_id: restaurantFilter.trim() || null,
        }),
        supabase.rpc('admin_get_web_vitals_daily_secure', {
          p_from: fromStr,
          p_to: toStr,
        }),
      ]);
      if (rpcErr) throw rpcErr;
      setTotals((data?.totals || null) as FunnelTotals | null);
      setWebVitals(Array.isArray(vitalsData) ? (vitalsData as WebVitalDayRow[]) : []);
    } catch (e: any) {
      setError(e?.message || 'Failed to load funnel');
    } finally {
      setLoading(false);
    }
  }, [days, platformFilter, restaurantFilter]);

  useEffect(() => {
    void loadFunnel();
  }, [loadFunnel]);

  const baseCount = Math.max(1, totals?.home_view || 0);

  const handleCopyTable = async () => {
    if (!totals) return;
    const lines = [
      ['Stage', 'Count', 'Conversion %'].join('\t'),
      ...STAGES.map((st) => {
        const count = Number(totals[st.key] || 0);
        const pct = totals.home_view > 0 ? ((count / baseCount) * 100).toFixed(1) : '0.0';
        const label = st.labels[language];
        return [label, String(count), `${pct}%`].join('\t');
      }),
    ].join('\n');

    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(lines);
      }
      showToast({ message: translate('admin.funnel.copied', language), type: 'success' });
    } catch {
      showToast({ message: translate('admin.funnel.copied', language), type: 'info' });
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate('admin.funnel.title', language)}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate('admin.funnel.subtitle', language)}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.copyBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          onPress={handleCopyTable}
          disabled={!totals}
        >
          <Ionicons name="copy-outline" size={16} color={colors.primary} />
          <Text style={[styles.copyText, { color: colors.primary }]}>
            {translate('admin.funnel.copyTable', language)}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filtersRow}>
        {([7, 30, 90] as const).map((d) => (
          <TouchableOpacity
            key={d}
            style={[
              styles.chip,
              {
                borderColor: days === d ? colors.primary : colors.border,
                backgroundColor: days === d ? colors.primarySoft : colors.surface,
              },
            ]}
            onPress={() => setDays(d)}
          >
            <Text style={[styles.chipText, { color: days === d ? colors.primary : colors.textPrimary }]}>
              {`${d}d`}
            </Text>
          </TouchableOpacity>
        ))}

        {(['ALL', 'web', 'ios', 'android'] as const).map((plat) => (
          <TouchableOpacity
            key={plat}
            style={[
              styles.chip,
              {
                borderColor: platformFilter === plat ? colors.primary : colors.border,
                backgroundColor: platformFilter === plat ? colors.primarySoft : colors.surface,
              },
            ]}
            onPress={() => setPlatformFilter(plat)}
          >
            <Text style={[styles.chipText, { color: platformFilter === plat ? colors.primary : colors.textPrimary }]}>
              {plat === 'ALL' ? translate('admin.funnel.allPlatforms', language) : plat}
            </Text>
          </TouchableOpacity>
        ))}

        <TextInput
          value={restaurantFilter}
          onChangeText={setRestaurantFilter}
          placeholder="restaurant_id"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surface }]}
        />
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: Spacing.xl }} />
      ) : error ? (
        <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
      ) : totals ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {STAGES.map((st) => {
            const count = Number(totals[st.key] || 0);
            const pct = totals.home_view > 0 ? Math.min(100, (count / baseCount) * 100) : 0;
            const label = st.labels[language];
            return (
              <View key={st.key} style={styles.stageRow}>
                <View style={styles.stageHeader}>
                  <Text style={[styles.stageLabel, { color: colors.textPrimary }]}>{label}</Text>
                  <Text style={[styles.stageValue, { color: colors.textSecondary }]}>
                    {`${formatNumber(count)} (${pct.toFixed(1)}%)`}
                  </Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.primary }]} />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {webVitals.length > 0 ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={[styles.stageLabel, { color: colors.textPrimary }]}>
            {translate('analytics.webVitalsTitle')}
          </Text>
          {webVitals.slice(0, 14).map((row) => (
            <View key={row.day_eat} style={styles.stageHeader}>
              <Text style={[styles.stageValue, { color: colors.textPrimary }]}>{row.day_eat}</Text>
              <Text style={[styles.stageValue, { color: colors.textSecondary }]}>
                {`LCP p75: ${row.lcp_p75_ms ?? '-'} ms · INP p75: ${row.inp_p75_ms ?? '-'} ms · CLS p75: ${row.cls_p75 ?? '-'} (${row.samples})`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.appBackground },
    content: { padding: Spacing.lg, gap: Spacing.md },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
    flex: { flex: 1 },
    title: { ...Typography.title },
    subtitle: { ...Typography.caption, marginTop: 2 },
    copyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
    },
    copyText: { ...Typography.label, fontWeight: '600' },
    filtersRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, alignItems: 'center' },
    chip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.pill,
      borderWidth: 1,
    },
    chipText: { ...Typography.caption, fontWeight: '600' },
    input: {
      borderWidth: 1,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      minWidth: 150,
      ...Typography.caption,
    },
    card: {
      borderRadius: Radii.lg,
      borderWidth: 1,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    stageRow: { gap: 4 },
    stageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    stageLabel: { ...Typography.label },
    stageValue: { ...Typography.caption },
    barTrack: { height: 10, borderRadius: 5, overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: 5 },
    errorText: { ...Typography.body },
  });
