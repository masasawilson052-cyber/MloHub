import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import {
  mapMoneyControlErrorToI18nKey,
  moneyControlsRepository,
  OpeningBalanceRow,
  OpeningBalancesReport,
} from '../../../repositories/moneyControls.repository';
import { createAdminMoneyOutStyles } from './AdminMoneyOutStyles';

interface AdminOpeningBalancesPanelProps {
  language?: 'en' | 'sw';
}

export const AdminOpeningBalancesPanel: React.FC<AdminOpeningBalancesPanelProps> = ({
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { showToast } = useToast();

  const [report, setReport] = useState<OpeningBalancesReport | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const reportError = useCallback(
    (err: unknown) => {
      const raw = err instanceof Error ? err.message : '';
      const key = raw ? mapMoneyControlErrorToI18nKey(raw) : null;
      showToast(key ? translate(key, language) : raw || translate('common.error', language), 'error');
    },
    [language, showToast]
  );

  const handleDryRun = useCallback(async () => {
    setBusy(true);
    try {
      const res = await moneyControlsRepository.runOpeningBalances(true);
      setReport(res);
      setSelectedIds([]);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }, [reportError]);

  const canSelectRow = (row: OpeningBalanceRow): boolean =>
    row.gap_tzs !== 0 && !row.already_applied && row.needs_review_orders === 0;

  const toggleRow = (row: OpeningBalanceRow) => {
    if (!canSelectRow(row)) return;
    setSelectedIds((prev) =>
      prev.includes(row.restaurant_id)
        ? prev.filter((id) => id !== row.restaurant_id)
        : [...prev, row.restaurant_id]
    );
  };

  const selectedTotalGap = useMemo(() => {
    if (!report) return 0;
    return report.rows
      .filter((r) => selectedIds.includes(r.restaurant_id))
      .reduce((acc, r) => acc + r.gap_tzs, 0);
  }, [report, selectedIds]);

  const handleConfirmApply = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const res = await moneyControlsRepository.runOpeningBalances(false, selectedIds);
      setConfirmOpen(false);
      setSelectedIds([]);
      showToast(
        translate('admin.moneyControls.appliedToast', language, { count: res.applied_count }),
        'success'
      );
      const refreshed = await moneyControlsRepository.runOpeningBalances(true);
      setReport(refreshed);
    } catch (err) {
      setConfirmOpen(false);
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.rowMain}>
            <Text style={styles.sectionTitle}>{translate('admin.moneyControls.openingTitle', language)}</Text>
            <Text style={styles.rowMeta}>{translate('admin.moneyControls.openingSubtitle', language)}</Text>
          </View>
          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.secondaryBtn} disabled={busy} onPress={handleDryRun}>
              <Ionicons name="analytics-outline" size={16} color={colors.textPrimary} />
              <Text style={styles.secondaryBtnText}>{translate('admin.moneyControls.runDryRun', language)}</Text>
            </TouchableOpacity>
            {selectedIds.length > 0 ? (
              <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={() => setConfirmOpen(true)}>
                <Text style={styles.primaryBtnText}>
                  {translate('admin.moneyControls.applySelected', language, { count: selectedIds.length })}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {busy ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}

        {report
          ? report.rows.map((row) => {
              const selectable = canSelectRow(row);
              const checked = selectedIds.includes(row.restaurant_id);
              return (
                <TouchableOpacity
                  key={row.restaurant_id}
                  style={styles.rowItem}
                  disabled={!selectable}
                  onPress={() => toggleRow(row)}
                >
                  <Ionicons
                    name={
                      !selectable
                        ? 'remove-circle-outline'
                        : checked
                          ? 'checkbox'
                          : 'square-outline'
                    }
                    size={22}
                    color={!selectable ? colors.textMuted : checked ? colors.primary : colors.textSecondary}
                  />
                  <View style={styles.rowMain}>
                    <Text style={styles.rowTitle}>{row.restaurant_name}</Text>
                    <Text style={styles.rowMeta}>
                      {`${translate('admin.moneyControls.countedOrders', language, { count: row.counted_orders })} · ${translate('admin.moneyControls.expectedVsLedger', language, { expected: formatTzs(row.expected_net_tzs), ledger: formatTzs(row.ledger_net_tzs) })}`}
                    </Text>
                    {row.needs_review_orders > 0 ? (
                      <Text style={styles.pausedText}>
                        {translate('admin.moneyControls.needsReviewBadge', language, { count: row.needs_review_orders })}
                      </Text>
                    ) : row.already_applied ? (
                      <Text style={styles.rowMeta}>{translate('admin.moneyControls.alreadyApplied', language)}</Text>
                    ) : row.gap_tzs === 0 ? (
                      <Text style={styles.rowMeta}>{translate('admin.moneyControls.inSync', language)}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.amountText}>{formatTzs(row.gap_tzs)}</Text>
                </TouchableOpacity>
              );
            })
          : null}
      </View>

      <ConfirmSheet
        visible={confirmOpen}
        title={translate('admin.moneyControls.confirmApplyTitle', language)}
        message={translate('admin.moneyControls.confirmApplyBody', language, {
          count: selectedIds.length,
          total: formatTzs(selectedTotalGap),
        })}
        isLoading={busy}
        onConfirm={handleConfirmApply}
        onCancel={() => setConfirmOpen(false)}
      />
    </View>
  );
};
