import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import { serverNow } from '../../utils/eatTime';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

import { useTheme } from '../../context/ThemeContext';


import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';
import { AdminFunnelPanel } from './AdminFunnelPanel';
import { TouchableOpacity } from 'react-native';

interface SearchQueryRow {
  query: string;
  count: number;
}

interface ZeroResultRow {
  ward_name: string | null;
  query: string;
  count: number;
}

interface PlatformAnalyticsProps {
  language?: 'en' | 'sw';
}

export const PlatformAnalytics: React.FC<PlatformAnalyticsProps> = ({
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [loading, setLoading] = useState(true);
  const [totalSearches, setTotalSearches] = useState(0);
  const [zeroResultCount, setZeroResultCount] = useState(0);
  const [matchRatePct, setMatchRatePct] = useState<number | null>(null);
  const [zeroResultPct, setZeroResultPct] = useState<number | null>(null);
  const [topSearches, setTopSearches] = useState<SearchQueryRow[]>([]);
  const [supplyGaps, setSupplyGaps] = useState<ZeroResultRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'SEARCH' | 'FUNNEL'>('FUNNEL');

  useEffect(() => {
    let cancelled = false;

    const loadAnalytics = async () => {
      setLoading(true);
      setError(null);

      if (!isSupabaseConfigured()) {
        setError('Analytics unavailable: Supabase is not configured.');
        setLoading(false);
        return;
      }

      try {
        const now = new Date();
        const thirtyDaysAgo = new Date(serverNow() - 30 * 24 * 60 * 60 * 1000);

        // First try authoritative server-side SQL aggregation RPC
        const { data: rpcData, error: rpcError } = await supabase.rpc('get_admin_search_demand_metrics', {
          p_from: thirtyDaysAgo.toISOString(),
          p_to: now.toISOString(),
        });

        if (!rpcError && rpcData && !cancelled) {
          const total = Number(rpcData.total_searches ?? 0);
          const zero = Number(rpcData.zero_result_searches ?? 0);
          setTotalSearches(total);
          setZeroResultCount(zero);
          if (total > 0) {
            setMatchRatePct(rpcData.success_rate != null ? Math.round(Number(rpcData.success_rate)) : null);
            setZeroResultPct(rpcData.zero_result_rate != null ? Math.round(Number(rpcData.zero_result_rate)) : null);
          } else {
            setMatchRatePct(null);
            setZeroResultPct(null);
          }
          setTopSearches(rpcData.top_queries || []);
          setSupplyGaps(rpcData.supply_gaps || rpcData.unmet_demand_by_ward || []);
          setLoading(false);
          return;
        }

        // Fallback to table queries if RPC is unavailable in current migration state
        const thirtyDaysAgoIso = thirtyDaysAgo.toISOString();

        const [searchRes, zeroRes, topRes, gapRes] = await Promise.all([
          supabase
            .from('search_analytics_events')
            .select('id', { count: 'exact', head: true })
            .gte('created_at', thirtyDaysAgoIso),

          supabase
            .from('zero_result_events')
            .select('id', { count: 'exact', head: true })
            .gte('created_at', thirtyDaysAgoIso),

          supabase
            .from('search_analytics_events')
            .select('query')
            .gte('created_at', thirtyDaysAgo)
            .not('query', 'is', null)
            .limit(500),

          supabase
            .from('zero_result_events')
            .select('query, ward_name')
            .gte('created_at', thirtyDaysAgo)
            .not('query', 'is', null)
            .limit(500),
        ]);

        if (cancelled) return;

        const total = searchRes.count ?? 0;
        const zeroCount = zeroRes.count ?? 0;
        setTotalSearches(total);
        setZeroResultCount(zeroCount);

        if (total > 0) {
          const zPct = Math.round((zeroCount / total) * 100);
          setZeroResultPct(zPct);
          setMatchRatePct(100 - zPct);
        } else {
          // Truthful metric: NEVER claim 100% success on 0 searches
          setZeroResultPct(null);
          setMatchRatePct(null);
        }

        // Aggregate top queries client-side
        const queryCounts: Record<string, number> = {};
        (topRes.data || []).forEach((row: any) => {
          const q = (row.query || '').toLowerCase().trim();
          if (q) queryCounts[q] = (queryCounts[q] || 0) + 1;
        });
        const sortedQueries = Object.entries(queryCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([query, count]) => ({ query, count }));
        setTopSearches(sortedQueries);

        // Aggregate supply gaps by ward
        const wardGaps: Record<string, { queries: Record<string, number>; ward: string }> = {};
        (gapRes.data || []).forEach((row: any) => {
          const ward = row.ward_name || 'Unknown Area';
          const q = (row.query || '').toLowerCase().trim();
          if (!wardGaps[ward]) wardGaps[ward] = { queries: {}, ward };
          if (q) wardGaps[ward].queries[q] = (wardGaps[ward].queries[q] || 0) + 1;
        });
        const gapList: ZeroResultRow[] = Object.values(wardGaps)
          .map(({ ward, queries }) => {
            const topQuery = Object.entries(queries).sort((a, b) => b[1] - a[1])[0];
            return topQuery
              ? { ward_name: ward, query: topQuery[0], count: topQuery[1] }
              : null;
          })
          .filter(Boolean) as ZeroResultRow[];
        gapList.sort((a, b) => b.count - a.count);
        setSupplyGaps(gapList.slice(0, 6));
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Failed to load analytics.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAnalytics();
    return () => { cancelled = true; };
  }, []);


  if (activeSubTab === 'FUNNEL') {
    return (
      <View style={styles.container}>
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: Spacing.lg, paddingTop: Spacing.md }}>
          <TouchableOpacity
            onPress={() => setActiveSubTab('FUNNEL')}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: Radii.pill,
              backgroundColor: colors.primary,
            }}
          >
            <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>
              {translate('admin.funnel.title', language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setActiveSubTab('SEARCH')}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: Radii.pill,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>
              {translate('admin.platformAnalytics.foodDiscoverySearchDemand', language)}
            </Text>
          </TouchableOpacity>
        </View>
        <AdminFunnelPanel language={language} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.md }}>
        <TouchableOpacity
          onPress={() => setActiveSubTab('FUNNEL')}
          style={{
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: Radii.pill,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>
            {translate('admin.funnel.title', language)}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setActiveSubTab('SEARCH')}
          style={{
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: Radii.pill,
            backgroundColor: colors.primary,
          }}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>
            {translate('admin.platformAnalytics.foodDiscoverySearchDemand', language)}
          </Text>
        </TouchableOpacity>
      </View>
      {/* Header */}
      <View style={styles.headerArea}>
        <Text style={styles.title}>
          {translate("admin.platformAnalytics.foodDiscoverySearchDemand", language)}
        </Text>
        <Text style={styles.subtitle}>
          {translate("admin.platformAnalytics.liveDataFromSearch", language)}
        </Text>
      </View>

      {loading && (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{translate("admin.ui.loadingSearchTelemetry")}</Text>
        </View>
      )}

      {error && !loading && (
        <View style={styles.errorCard}>
          <Ionicons name="alert-circle-outline" size={32} color={colors.error} />
          <Text style={styles.errorTitle}>{translate("admin.ui.analyticsUnavailable")}</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {!loading && !error && (
        <>
          {/* Discovery Funnel KPIs */}
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiValue}>{formatNumber(totalSearches)}</Text>
              <Text style={styles.kpiLabel}>
                {translate("admin.platformAnalytics.dishSearchQueries", language)}
              </Text>
              <Text style={styles.kpiSub}>
                {translate("admin.platformAnalytics.past30Days", language)}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={[styles.kpiValue, { color: colors.info }]}>
                {matchRatePct !== null ? `${matchRatePct}%` : '—'}
              </Text>
              <Text style={styles.kpiLabel}>
                {translate("admin.platformAnalytics.searchSuccessRate", language)}
              </Text>
              <Text style={styles.kpiSub}>
                {matchRatePct !== null
                  ? (translate("admin.platformAnalytics.queriesWithResults", language))
                  : (translate("admin.platformAnalytics.noSearchDataYet", language))}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={[styles.kpiValue, { color: zeroResultPct !== null && zeroResultPct > 20 ? colors.error : colors.warning }]}>
                {zeroResultPct !== null ? `${zeroResultPct}%` : '—'}
              </Text>
              <Text style={styles.kpiLabel}>
                {translate("admin.platformAnalytics.zeroResultRate", language)}
              </Text>
              <Text style={styles.kpiSub}>
                {zeroResultPct !== null
                  ? (translate("admin.platformAnalytics.supplyGapSignal", language))
                  : (translate("admin.platformAnalytics.noSearchDataYet", language))}
              </Text>
            </View>

          </View>

          {/* Top Dish Searches */}
          {topSearches.length > 0 ? (
            <View style={styles.sectionCard}>
              <Text style={styles.cardTitle}>
                {translate("admin.platformAnalytics.topSearchedDishes", language)}
              </Text>
              <View style={styles.table}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.th, { flex: 3 }]}>
                    {translate("admin.platformAnalytics.searchQuery", language)}
                  </Text>
                  <Text style={[styles.th, { flex: 1, textAlign: 'right' }]}>
                    {translate("admin.platformAnalytics.count", language)}
                  </Text>
                </View>
                {topSearches.map((item, idx) => (
                  <View key={idx} style={styles.tableRow}>
                    <Text style={[styles.tdBold, { flex: 3 }]}>{item.query}</Text>
                    <Text style={[styles.td, { flex: 1, textAlign: 'right' }]}>
                      {formatNumber(item.count)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.emptyStateCard}>
              <Ionicons name="search-outline" size={40} color={colors.textMuted} />
              <Text style={styles.emptyStateTitle}>
                {translate("admin.platformAnalytics.noSearchDataYet2", language)}
              </Text>
              <Text style={styles.emptyStateText}>
                {translate("admin.platformAnalytics.searchAnalyticsWillAppear", language)}
              </Text>
            </View>
          )}

          {/* Supply vs Demand Gaps */}
          {supplyGaps.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.gapHeader}>
                <View>
                  <Text style={styles.cardTitle}>
                    {translate("admin.platformAnalytics.neighborhoodSupplyVsDemand", language)}
                  </Text>
                  <Text style={styles.cardSubtitle}>
                    {translate("admin.platformAnalytics.zeroResultSearchesBy", language)}
                  </Text>
                </View>
                <View style={styles.onboardingOpportunityPill}>
                  <Text style={styles.opportunityText}>{translate("admin.ui.vendorRecruitment")}</Text>
                </View>
              </View>

              <View style={styles.gapGrid}>
                {supplyGaps.map((gap, idx) => (
                  <View key={idx} style={styles.gapCard}>
                    <View style={styles.gapTop}>
                      <Text style={styles.gapNeighborhood}>{gap.ward_name || 'Unknown'}</Text>
                      <View style={styles.demandPill}>
                        <Text style={styles.demandScoreText}>{gap.count}{' '}{translate("admin.ui.misses")}</Text>
                      </View>
                    </View>
                    <Text style={styles.gapDish}>
                      {translate("admin.platformAnalytics.unmetDemand", language)}
                      {gap.query}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.xl,
  },
  headerArea: {
    gap: 4,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
  },
  loadingCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: Spacing.md,
  },
  loadingText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    marginTop: 8,
  },
  errorCard: {
    backgroundColor: colors.dangerSoft,
    borderRadius: Radii.lg,
    padding: Spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.danger,
    gap: Spacing.sm,
  },
  errorTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.danger,
  },
  errorText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.danger,
    textAlign: 'center',
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  kpiCard: {
    flex: 1,
    minWidth: 160,
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  kpiValue: {
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  kpiLabel: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  kpiSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sectionCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...Shadows.sm,
  },
  cardTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  table: {
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: colors.appBackground,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  th: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    alignItems: 'center',
  },
  tdBold: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    textTransform: 'capitalize',
  },
  td: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
  },
  gapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  onboardingOpportunityPill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  opportunityText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.primary,
  },
  gapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  gapCard: {
    flex: 1,
    minWidth: 240,
    backgroundColor: colors.appBackground,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Spacing.md,
    gap: 6,
  },
  gapTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gapNeighborhood: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  demandPill: {
    backgroundColor: colors.infoSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  demandScoreText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.info,
  },
  gapDish: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    fontWeight: '500',
    textTransform: 'capitalize',
  },
  emptyStateCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: Spacing.xl,
    gap: Spacing.sm,
  },
  emptyStateTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: Spacing.xs,
  },
  emptyStateText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 480,
    lineHeight: 18,
  },
});
