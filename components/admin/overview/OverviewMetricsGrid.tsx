import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { AdminTabId } from '../AdminSidebar';
import { AdminOverviewMetrics } from '../../../types/admin';
import { formatTzs } from '../../../config/platformFees';

interface OverviewMetricsGridProps {
  metrics: AdminOverviewMetrics;
  onNavigateTab: (tab: AdminTabId) => void;
}

export const OverviewMetricsGrid: React.FC<OverviewMetricsGridProps> = ({
  metrics,
  onNavigateTab,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const cards: {
    label: string;
    value: string;
    icon: keyof typeof Ionicons.glyphMap;
    tab: AdminTabId;
    accent?: string;
  }[] = [
    {
      label: t('adminOverviewKpiRestaurants'),
      value: String(metrics.totalRestaurants),
      icon: 'restaurant-outline',
      tab: 'RESTAURANTS',
    },
    {
      label: t('adminOverviewKpiVerified'),
      value: String(metrics.verifiedSellers),
      icon: 'shield-checkmark-outline',
      tab: 'VERIFICATION',
      accent: colors.success,
    },
    {
      label: t('adminOverviewKpiPendingApps'),
      value: String(metrics.pendingApplications),
      icon: 'document-text-outline',
      tab: 'APPLICATIONS',
      accent: metrics.pendingApplications > 0 ? colors.warning : colors.primary,
    },
    {
      label: t('adminOverviewKpiOpenReports'),
      value: String(metrics.openReports),
      icon: 'flag-outline',
      tab: 'REPORTS',
      accent: metrics.openReports > 0 ? colors.danger : colors.primary,
    },
    {
      label: t('adminOverviewKpiOrders'),
      value: `${metrics.completedOrders} / ${metrics.totalOrders}`,
      icon: 'receipt-outline',
      tab: 'OPERATIONS',
    },
    {
      label: t('adminOverviewKpiGmv'),
      value: formatTzs(metrics.capturedVolumeTzs),
      icon: 'cash-outline',
      tab: 'PAYMENTS',
      accent: colors.success,
    },
    {
      label: t('adminOverviewKpiRevenue'),
      value: formatTzs(metrics.platformRevenueTzs),
      icon: 'trending-up-outline',
      tab: 'SETTLEMENTS',
      accent: colors.primary,
    },
    {
      label: t('adminOverviewKpiFreshness'),
      value: `${metrics.freshnessScorePct ?? 100}%`,
      icon: 'sparkles-outline',
      tab: 'VERIFICATION',
    },
    {
      label: t('adminOverviewKpiIncidents'),
      value: String(metrics.openIncidentsCount ?? 0),
      icon: 'warning-outline',
      tab: 'SETTINGS',
      accent: (metrics.openIncidentsCount ?? 0) > 0 ? colors.danger : colors.success,
    },
  ];

  return (
    <View style={styles.grid}>
      {cards.map((c) => (
        <TouchableOpacity
          key={c.label}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => onNavigateTab(c.tab)}
          activeOpacity={0.85}
        >
          <Ionicons name={c.icon} size={18} color={c.accent || colors.primary} />
          <Text style={[styles.value, { color: c.accent || colors.textPrimary }]} numberOfLines={1}>
            {c.value}
          </Text>
          <Text style={[styles.label, { color: colors.textSecondary }]} numberOfLines={2}>
            {c.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    flex: 1,
    minWidth: 150,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  value: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  label: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
