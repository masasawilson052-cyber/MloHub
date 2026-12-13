import { Typography } from '../../theme/typography';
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
import { translate } from '../../i18n/translate';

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
        title: translate("admin.adminOver.openPlatformIncidents", isSw ? 'sw' : 'en'),
        description: translate("admin.adminOver.oneOrMoreEmergency", isSw ? 'sw' : 'en'),
        targetTab: 'SETTINGS',
        count: metrics.openIncidentsCount,
      });
    }
    if (metrics.pendingApplications > 0) {
      computedAttention.push({
        id: 'att-apps',
        severity: 'HIGH',
        title: t('adminOverviewKpiPendingApps'),
        description: translate("admin.adminOver.restaurantApplicationsAwaitingReview", isSw ? 'sw' : 'en'),
        targetTab: 'APPLICATIONS',
        count: metrics.pendingApplications,
      });
    }
    if (metrics.pendingRefunds > 0) {
      computedAttention.push({
        id: 'att-refunds',
        severity: 'HIGH',
        title: translate("admin.adminOver.pendingRefunds", isSw ? 'sw' : 'en'),
        description: translate("admin.adminOver.customerRefundRequestsAwaiting", isSw ? 'sw' : 'en'),
        targetTab: 'REFUNDS',
        count: metrics.pendingRefunds,
      });
    }
    if (metrics.stalePayments > 0) {
      computedAttention.push({
        id: 'att-stale-pay',
        severity: 'HIGH',
        title: translate("admin.adminOver.stalePayments", isSw ? 'sw' : 'en'),
        description: translate("admin.adminOver.paymentsPendingOver15", isSw ? 'sw' : 'en'),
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
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  subtitle: { fontSize: Typography.bodySmall.fontSize, marginTop: 2 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  refreshText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  center: { padding: 40, alignItems: 'center' },
  errBox: { borderWidth: 1, borderRadius: 10, padding: 14, gap: 8 },
  errText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  retry: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
});
