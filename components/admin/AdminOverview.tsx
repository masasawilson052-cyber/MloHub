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
import { AdminTabId } from './AdminSidebar';
import { PlatformHealthStatus } from '../../services/AdminSystemHealthService';
import { AdminOverviewRepository } from '../../repositories/adminOverview.repository';
import { AdminOverviewMetrics } from '../../types/admin';
import { OverviewMetricsGrid } from './overview/OverviewMetricsGrid';
import { AttentionItem, OverviewAttentionSection } from './overview/OverviewAttentionSection';

export type { AttentionItem };

interface AdminOverviewProps {
  stats?: {
    totalRestaurants: number;
    basicSellers: number;
    verifiedSellers: number;
    suspendedRestaurants: number;
    pendingApplications: number;
    openReports: number;
    totalOrders: number;
    completedOrders: number;
    grossVolumeTzs: number;
    platformRevenueTzs: number;
    freshnessScorePct: number;
  };
  attentionItems?: AttentionItem[];
  systemHealth?: PlatformHealthStatus | null;
  onNavigateTab: (tab: AdminTabId) => void;
  language?: 'en' | 'sw';
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({
  attentionItems,
  systemHealth,
  onNavigateTab,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';

  const [metrics, setMetrics] = useState<AdminOverviewMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const m = await AdminOverviewRepository.getMetrics();
      setMetrics(m);
    } catch (e: any) {
      setError(e?.message || t('adminActionFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const computedAttention: AttentionItem[] = [...(attentionItems || [])];
  if (metrics) {
    if ((metrics.openIncidentsCount || 0) > 0) {
      computedAttention.unshift({
        id: 'att-open-incidents',
        severity: 'CRITICAL',
        title: isSw ? 'Matukio ya Dharura Yaliyo Wazi' : 'Open Platform Incidents',
        description: isSw
          ? 'Swichi ya dharura imewashwa. Kagua kwenye Mipangilio au Live.'
          : 'One or more emergency switches are active.',
        targetTab: 'SETTINGS',
        count: metrics.openIncidentsCount,
      });
    }
    if (metrics.pendingApplications > 0) {
      computedAttention.push({
        id: 'att-apps',
        severity: 'HIGH',
        title: t('adminOverviewKpiPendingApps'),
        description: isSw ? 'Maombi ya migahawa yanasubiri kukaguliwa.' : 'Restaurant applications awaiting review.',
        targetTab: 'APPLICATIONS',
        count: metrics.pendingApplications,
      });
    }
    if (metrics.pendingRefunds > 0) {
      computedAttention.push({
        id: 'att-refunds',
        severity: 'HIGH',
        title: isSw ? 'Marejesho Yanayosubiri' : 'Pending Refunds',
        description: isSw ? 'Maombi ya marejesho ya wateja yanahitaji uamuzi.' : 'Customer refund requests awaiting action.',
        targetTab: 'REFUNDS',
        count: metrics.pendingRefunds,
      });
    }
    if (metrics.stalePayments > 0) {
      computedAttention.push({
        id: 'att-stale-pay',
        severity: 'HIGH',
        title: isSw ? 'Malipo Yaliyokwama' : 'Stale Payments',
        description: isSw ? 'Malipo yanasubiri uthibitisho zaidi ya dakika 15.' : 'Payments pending over 15 minutes.',
        targetTab: 'PAYMENTS',
        count: metrics.stalePayments,
      });
    }
  }
  if (systemHealth && systemHealth.status !== 'HEALTHY') {
    computedAttention.unshift({
      id: 'att-sys-health',
      severity: systemHealth.status === 'DOWN' ? 'CRITICAL' : 'HIGH',
      title: t('adminTabHealth'),
      description: systemHealth.message || t('adminHealthSubtitle'),
      targetTab: 'HEALTH',
      count: 1,
    });
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('adminOverviewTitle')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {t('adminOverviewSubtitle')}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.refreshBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={loadMetrics}
        >
          <Ionicons name="refresh" size={16} color={colors.textPrimary} />
          <Text style={[styles.refreshText, { color: colors.textPrimary }]}>{t('adminRefresh')}</Text>
        </TouchableOpacity>
      </View>

      {loading && !metrics ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={[styles.errBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
          <Text style={[styles.errText, { color: colors.danger }]}>{error}</Text>
          <TouchableOpacity onPress={loadMetrics}>
            <Text style={[styles.retry, { color: colors.primary }]}>{t('adminRetry')}</Text>
          </TouchableOpacity>
        </View>
      ) : metrics ? (
        <>
          <OverviewAttentionSection items={computedAttention} onNavigateTab={onNavigateTab} />
          <OverviewMetricsGrid metrics={metrics} onNavigateTab={onNavigateTab} />
        </>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  title: { fontSize: 20, fontWeight: '900' },
  subtitle: { fontSize: 12.5, marginTop: 2 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  refreshText: { fontSize: 12.5, fontWeight: '700' },
  center: { padding: 40, alignItems: 'center' },
  errBox: { borderWidth: 1, borderRadius: 10, padding: 14, gap: 8 },
  errText: { fontSize: 13, fontWeight: '700' },
  retry: { fontSize: 13, fontWeight: '800' },
});
