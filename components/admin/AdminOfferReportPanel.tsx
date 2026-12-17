import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { formatTzs } from '../../utils/format';
import { LoyaltyRepository, OfferPerformanceReport } from '../../repositories/loyalty.repository';

export const AdminOfferReportPanel: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<OfferPerformanceReport | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await LoyaltyRepository.adminGetOfferPerformanceReport(4);
      setReport(data);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load offer report', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{t('adminOfferReportTitle')}</Text>
      <Text style={styles.subtitle}>{t('adminOfferReportSubtitle')}</Text>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
      ) : report ? (
        <>
          {report.platform_promotions_paused && (
            <View style={styles.alertBanner}>
              <Text style={styles.alertTitle}>{t('adminOfferReportPausedBanner')}</Text>
              {report.platform_promotions_paused_reason ? (
                <Text style={styles.alertSub}>{report.platform_promotions_paused_reason}</Text>
              ) : null}
            </View>
          )}

          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{t('adminOfferReportPlatSpendToday')}</Text>
              <Text style={styles.kpiVal}>{formatTzs(report.platform_spend_today_tzs)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{t('adminOfferReportDailyCap')}</Text>
              <Text style={styles.kpiVal}>{formatTzs(report.promotion_daily_cap_tzs)}</Text>
            </View>
          </View>

          <View style={styles.card}>
            {report.rows.length === 0 ? (
              <Text style={styles.emptyText}>{t('adminOfferReportEmpty')}</Text>
            ) : (
              report.rows.map((r) => (
                <View key={`${r.promotion_id}-${r.week_start}`} style={styles.row}>
                  <Text style={styles.rowTitle}>
                    {`${r.title_en || r.kind} · ${r.week_start}`}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {`${t('adminOfferReportOrders')}: ${r.orders_count} (${t('adminOfferReportNew')}: ${r.new_customers_count}, ${t('adminOfferReportReturning')}: ${r.returning_customers_count})`}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {[
                      `${t('adminOfferReportRestFunded')}: ${formatTzs(r.restaurant_funded_tzs)}`,
                      `${t('adminOfferReportPlatFunded')}: ${formatTzs(r.platform_funded_tzs)}`,
                      `${r.sales_per_discount_tzs}x`,
                    ].join(' · ')}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {`${t('adminOfferReportWithoutOffer')}: ${r.orders_without_offer_same_restaurants}`}
                  </Text>
                </View>
              ))
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: Spacing.md, gap: Spacing.md },
    title: { fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary },
    subtitle: { fontSize: Typography.labelLarge.fontSize, color: colors.textSecondary },
    alertBanner: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: Radii.md,
      padding: Spacing.md,
      gap: 4,
    },
    alertTitle: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.danger },
    alertSub: { fontSize: Typography.caption.fontSize, color: colors.textPrimary },
    kpiRow: { flexDirection: 'row', gap: Spacing.sm },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: 4,
    },
    kpiLabel: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
    kpiVal: { fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary },
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    emptyText: { fontSize: Typography.labelLarge.fontSize, color: colors.textMuted },
    row: {
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: 2,
    },
    rowTitle: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary },
    rowMeta: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
  });
