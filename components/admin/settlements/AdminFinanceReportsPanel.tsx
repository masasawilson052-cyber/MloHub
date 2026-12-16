import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';
import {
  AdminFinanceReportsResponse,
  invoicingReportsRepository,
} from '../../../repositories/invoicingReports.repository';
import {
  buildDailyMoneySummaryCsv,
  buildPayablesSummaryCsv,
  buildReceivablesAgeingCsv,
} from '../../../utils/financeReportCsv';
import { createAdminMoneyOutStyles } from './AdminMoneyOutStyles';
import { AdminTaxSettingsCard } from './AdminTaxSettingsCard';

interface AdminFinanceReportsPanelProps {
  currentUserId?: string;
  language?: 'en' | 'sw';
}

export const AdminFinanceReportsPanel: React.FC<AdminFinanceReportsPanelProps> = ({
  currentUserId,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { showToast } = useToast();
  const [report, setReport] = useState<AdminFinanceReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await invoicingReportsRepository.getAdminFinanceReports());
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : translate('common.error', language), 'error');
    } finally {
      setLoading(false);
    }
  }, [language, showToast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const downloadCsv = (filename: string, csv: string) => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }
    showToast(translate('invoicing.csvDownloaded', language), 'success');
  };

  if (loading || !report) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const chk = report.monthly_close_checklist;

  return (
    <View style={styles.container}>
      <AdminTaxSettingsCard currentUserId={currentUserId} language={language} onChanged={loadReport} />

      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>{translate('invoicing.reportsTitle', language)}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {report.tax_settings.vat_registered
              ? translate('invoicing.vatRegistered', language, {
                  vrn: report.tax_settings.vat_number || '',
                  rate: Math.round(report.tax_settings.vat_rate_bps / 100),
                })
              : translate('invoicing.notVatRegistered', language)}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('invoicing.monthlyClose', language)}</Text>
        <Text style={styles.rowMeta}>
          {chk.ledger_balanced
            ? translate('invoicing.ledgerBalanced', language)
            : translate('invoicing.ledgerUnbalanced', language, { count: chk.unbalanced_batches_count })}
        </Text>
        <Text style={styles.rowMeta}>
          {chk.open_reconciliation_mismatches === 0
            ? translate('invoicing.reconcileClean', language)
            : translate('invoicing.reconcileOpen', language, { count: chk.open_reconciliation_mismatches })}
        </Text>
        <Text style={styles.rowMeta}>
          {translate('invoicing.lastMonthInvoices', language, { count: chk.last_month_invoices_count })}
        </Text>
        {report.vat_summary.vat_registered ? (
          <Text style={styles.rowTitle}>
            {translate('invoicing.vatNetPayable', language, {
              amount: formatTzs(report.vat_summary.vat_net_payable_tzs),
            })}
          </Text>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>{translate('invoicing.dailySummary', language)}</Text>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() =>
              downloadCsv('daily-money-summary.csv', buildDailyMoneySummaryCsv(report.daily_money_summary))
            }
          >
            <Ionicons name="download-outline" size={16} color={colors.textPrimary} />
            <Text style={styles.secondaryBtnText}>{translate('invoicing.exportDailyCsv', language)}</Text>
          </TouchableOpacity>
        </View>
        {report.daily_money_summary.length === 0 ? (
          <Text style={styles.emptyText}>{translate('invoicing.noRows', language)}</Text>
        ) : (
          report.daily_money_summary.slice(0, 10).map((d) => (
            <View key={d.day_eat} style={styles.rowItem}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{d.day_eat}</Text>
                <Text style={styles.rowMeta}>
                  {`${formatTzs(d.online_collected_tzs)} · ${formatTzs(d.commission_and_fees_tzs)} · ${formatTzs(d.payouts_tzs)}`}
                </Text>
              </View>
              <Text style={styles.amountText}>{formatTzs(d.commission_and_fees_tzs)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>{translate('invoicing.receivablesAgeing', language)}</Text>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() =>
              downloadCsv('receivables-ageing.csv', buildReceivablesAgeingCsv(report.receivables_ageing))
            }
          >
            <Ionicons name="download-outline" size={16} color={colors.textPrimary} />
            <Text style={styles.secondaryBtnText}>{translate('invoicing.exportReceivablesCsv', language)}</Text>
          </TouchableOpacity>
        </View>
        {report.receivables_ageing.length === 0 ? (
          <Text style={styles.emptyText}>{translate('invoicing.noRows', language)}</Text>
        ) : (
          report.receivables_ageing.map((r) => (
            <View key={r.restaurant_id} style={styles.rowItem}>
              <Text style={styles.rowTitle}>{`${r.restaurant_name} (${r.age_days}d)`}</Text>
              <Text style={styles.amountText}>{formatTzs(r.owed_tzs)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>{translate('invoicing.payablesSummary', language)}</Text>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() =>
              downloadCsv('payables-summary.csv', buildPayablesSummaryCsv(report.payables_summary))
            }
          >
            <Ionicons name="download-outline" size={16} color={colors.textPrimary} />
            <Text style={styles.secondaryBtnText}>{translate('invoicing.exportPayablesCsv', language)}</Text>
          </TouchableOpacity>
        </View>
        {report.payables_summary.length === 0 ? (
          <Text style={styles.emptyText}>{translate('invoicing.noRows', language)}</Text>
        ) : (
          report.payables_summary.map((p) => (
            <View key={p.restaurant_id} style={styles.rowItem}>
              <Text style={styles.rowTitle}>{p.restaurant_name}</Text>
              <Text style={styles.amountText}>{formatTzs(p.payable_tzs)}</Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
};
