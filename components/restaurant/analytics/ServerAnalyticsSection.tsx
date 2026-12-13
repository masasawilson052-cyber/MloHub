import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { formatTzs } from '../../../utils/formatters';
import { PortalWorkspaceRepository } from '../../../repositories/portalWorkspace.repository';
import { ServerRestaurantAnalytics } from '../../../types/domain';

type PresetKey = 'TODAY' | '7D' | '30D' | '90D';

function computeDateRange(preset: PresetKey): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const daysBack = preset === 'TODAY' ? 0 : preset === '7D' ? 6 : preset === '30D' ? 29 : 89;
  const fromDate = new Date(now.getTime() - daysBack * 86_400_000);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

export interface ServerAnalyticsPanelProps {
  restaurantId: string;
  branchId?: string;
  language: 'en' | 'sw';
}

export const ServerAnalyticsPanel: React.FC<ServerAnalyticsPanelProps> = ({
  restaurantId,
  branchId,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [preset, setPreset] = useState<PresetKey>('30D');
  const [report, setReport] = useState<ServerRestaurantAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    setError(null);
    try {
      const { from, to } = computeDateRange(preset);
      const res = await PortalWorkspaceRepository.getRestaurantAnalytics(
        restaurantId,
        branchId || null,
        from,
        to
      );
      setReport(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, branchId, preset]);

  useEffect(() => {
    void load();
  }, [load]);

  const presets: { key: PresetKey; labelKey: string }[] = [
    { key: 'TODAY', labelKey: 'portal.analytics.presetToday' },
    { key: '7D', labelKey: 'portal.analytics.preset7d' },
    { key: '30D', labelKey: 'portal.analytics.preset30d' },
    { key: '90D', labelKey: 'portal.analytics.preset90d' },
  ];

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate('portal.analytics.serverTitle', language)}
        </Text>
        <View style={styles.presetRow}>
          {presets.map((p) => {
            const active = preset === p.key;
            return (
              <TouchableOpacity
                key={p.key}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setPreset(p.key)}
                accessibilityRole="button"
              >
                <Text style={[styles.presetText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                  {translate(p.labelKey, language)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading && !report ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 32 }} />
      ) : error ? (
        <Text style={[styles.emptyText, { color: colors.danger }]}>{error}</Text>
      ) : report ? (
        <>
          <View style={styles.kpiGrid}>
            <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.orders', language)}</Text>
              <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{report.totals.ordersCount}</Text>
            </View>
            {report.totals.canViewFinance && report.totals.foodSalesTzs !== null ? (
              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.foodSales', language)}</Text>
                <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{formatTzs(report.totals.foodSalesTzs)}</Text>
              </View>
            ) : null}
            {report.totals.canViewFinance && report.totals.youReceiveTzs !== null ? (
              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.youReceive', language)}</Text>
                <Text style={[styles.kpiVal, { color: colors.primary }]}>{formatTzs(report.totals.youReceiveTzs)}</Text>
              </View>
            ) : null}
            <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.acceptanceRate', language)}</Text>
              <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>
                {report.totals.acceptanceRatePct != null ? `${report.totals.acceptanceRatePct}%` : '—'}
              </Text>
            </View>
            <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.avgPrepVsPromised', language)}</Text>
              <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>
                {report.totals.avgPrepMinutes != null
                  ? `${report.totals.avgPrepMinutes} / ${report.totals.avgPromisedMinutes ?? '—'}`
                  : '—'}
              </Text>
            </View>
            <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.onTimeRate', language)}</Text>
              <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>
                {report.totals.onTimeReadyRatePct != null ? `${report.totals.onTimeReadyRatePct}%` : '—'}
              </Text>
            </View>
            <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{translate('portal.analytics.missedOrders', language)}</Text>
              <Text style={[styles.kpiVal, { color: report.totals.missedOrdersCount > 0 ? colors.danger : colors.textPrimary }]}>
                {report.totals.missedOrdersCount}
              </Text>
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="people-outline" size={18} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                {translate('portal.analytics.customersTitle', language)}
              </Text>
            </View>
            <View style={styles.splitRow}>
              <Text style={[styles.rowVal, { color: colors.textPrimary }]}>
                {`${translate('portal.analytics.newCustomers', language)}: ${report.customers.newCustomers}`}
              </Text>
              <Text style={[styles.rowVal, { color: colors.primary }]}>
                {`${translate('portal.analytics.repeatCustomers', language)}: ${report.customers.repeatCustomers}`}
              </Text>
            </View>
          </View>

          {report.topDishes.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                {translate('portal.analytics.topDishes', language)}
              </Text>
              {report.topDishes.map((d) => (
                <View key={d.menuItemId} style={styles.listRow}>
                  <Text style={[styles.rowLabel, { color: colors.textPrimary }]} numberOfLines={1}>{d.name}</Text>
                  <Text style={[styles.rowVal, { color: colors.textSecondary }]}>
                    {d.revenueTzs != null ? `${d.qty} · ${formatTzs(d.revenueTzs)}` : String(d.qty)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {report.slowDishes.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                {translate('portal.analytics.slowDishes', language)}
              </Text>
              {report.slowDishes.map((d) => (
                <View key={d.menuItemId} style={styles.listRow}>
                  <Text style={[styles.rowLabel, { color: colors.textPrimary }]} numberOfLines={1}>{d.name}</Text>
                  <Text style={[styles.rowVal, { color: colors.textMuted }]}>{String(d.qty)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {report.cancellationsByReason.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                {translate('portal.analytics.cancellations', language)}
              </Text>
              {report.cancellationsByReason.map((c) => (
                <View key={c.reasonCode} style={styles.listRow}>
                  <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{c.reasonCode}</Text>
                  <Text style={[styles.rowVal, { color: colors.danger }]}>{String(c.count)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          {translate('portal.analytics.noData', language)}
        </Text>
      )}
    </ScrollView>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1 },
    content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
    headerRow: { gap: Spacing.sm },
    title: { fontSize: Typography.H2.fontSize, fontWeight: '800' },
    presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    presetChip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: Radii.full,
      borderWidth: 1,
    },
    presetText: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    kpiCard: {
      flexGrow: 1,
      minWidth: 145,
      padding: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
      gap: 4,
    },
    kpiLabel: { fontSize: Typography.caption.fontSize, fontWeight: '600' },
    kpiVal: { fontSize: Typography.H3.fontSize, fontWeight: '800' },
    card: { padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.xs },
    cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    cardTitle: { fontSize: Typography.body.fontSize, fontWeight: '800' },
    splitRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
    listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
    rowLabel: { flex: 1, fontSize: Typography.bodySmall.fontSize, fontWeight: '600' },
    rowVal: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
    emptyText: { fontSize: Typography.bodySmall.fontSize, textAlign: 'center', paddingVertical: Spacing.lg },
  });
