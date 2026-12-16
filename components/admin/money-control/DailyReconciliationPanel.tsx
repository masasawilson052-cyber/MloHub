import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { MoneyControlRepository } from '../../../repositories/moneyControl.repository';
import { formatTzs } from '../../../config/platformFees';
import type { DailyMoneyReconciliationReport } from '../../../types/moneyControl';
import { exportReconciliationCsv } from './reconciliationCsv';
import { translate } from '../../../i18n/translate';
import { addEatDays, eatDateStr, serverNow } from '../../../utils/eatTime';

interface Props {
  language: 'en' | 'sw';
}

function getDarDateYmd(offsetDays = 0): string {
  return eatDateStr(addEatDays(serverNow(), offsetDays));
}

export const DailyReconciliationPanel: React.FC<Props> = ({ language }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [dateYmd, setDateYmd] = useState<string>(() => getDarDateYmd(0));
  const [report, setReport] = useState<DailyMoneyReconciliationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const load = useCallback(async (targetDate: string) => {
    setLoading(true);
    setError(null);
    setExportMsg(null);
    try {
      const data = await MoneyControlRepository.getDailyReconciliation(targetDate);
      setReport(data);
    } catch (e: any) {
      setError(e?.message || 'Failed to run daily money check.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(dateYmd);
  }, [dateYmd, load]);

  const handleExport = async () => {
    if (!report) return;
    try {
      const res = await exportReconciliationCsv(report);
      setExportMsg(translate("admin.dailyReconciliation.exportedCsv", isSw ? 'sw' : 'en', { v0: res.filename }));
    } catch (e: any) {
      setError(e?.message || 'CSV export failed.');
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            {translate("admin.dailyReconciliation.dailyMoneyCheckDar", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {translate("admin.dailyReconciliation.autoRunsAt06", isSw ? 'sw' : 'en')}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.exportBtn, { backgroundColor: colors.primary, opacity: report ? 1 : 0.5 }]}
          disabled={!report}
          onPress={handleExport}
        >
          <Ionicons name="download-outline" size={16} color={colors.white} />
          <Text style={styles.exportText}>{translate("admin.dailyReconciliation.exportCsv", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.dateBar}>
        <TouchableOpacity
          style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}
          onPress={() => setDateYmd(getDarDateYmd(0))}
        >
          <Text style={{ color: colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{translate("admin.dailyReconciliation.today", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}
          onPress={() => setDateYmd(getDarDateYmd(-1))}
        >
          <Text style={{ color: colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{translate("admin.dailyReconciliation.yesterday", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
        <TextInput
          style={[styles.dateInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.card }]}
          value={dateYmd}
          onChangeText={setDateYmd}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={colors.textMuted}
        />
        <TouchableOpacity style={[styles.chip, { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => load(dateYmd)}>
          <Text style={{ color: colors.white, fontSize: Typography.caption.fontSize, fontWeight: '800' }}>{translate("admin.dailyReconciliation.check", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {exportMsg ? <Text style={styles.okMsg}>{exportMsg}</Text> : null}

      {loading && !report ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
      ) : report ? (
        <View style={styles.wrap}>
          <View
            style={[
              styles.banner,
              {
                backgroundColor: report.allBalanced ? colors.successSoft : colors.dangerSoft,
                borderColor: report.allBalanced ? colors.success : colors.error,
              },
            ]}
          >
            <Ionicons
              name={report.allBalanced ? 'checkmark-circle' : 'alert-circle'}
              size={20}
              color={report.allBalanced ? colors.success : colors.error}
            />
            <Text style={{ color: report.allBalanced ? colors.success : colors.error, fontWeight: '800', fontSize: Typography.bodySmall.fontSize, flex: 1 }}>
              {report.allBalanced
                ? translate("admin.dailyReconciliation.allLinesBalancedOk", isSw ? 'sw' : 'en', { v0: report.reconciliationDate })
                : translate("admin.dailyReconciliation.mismatchOf", isSw ? 'sw' : 'en', { v0: report.reconciliationDate, v1: formatTzs(report.totalDiscrepancyTzs) })}
            </Text>
          </View>

          {report.lines.map((line) => {
            const isOk = line.status === 'OK';
            return (
              <View
                key={line.key}
                style={[styles.lineCard, { backgroundColor: colors.card, borderColor: isOk ? colors.border : colors.error }]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[styles.lineTitle, { color: colors.textPrimary }]}>
                    {isSw ? line.labelSw : line.labelEn}
                  </Text>
                  <Text style={isOk ? styles.badgeGreen : styles.badgeRed}>
                    {isOk ? 'OK' : `Diff ${formatTzs(line.differenceTzs)}`}
                  </Text>
                </View>

                <View style={styles.metricsRow}>
                  <Text style={[styles.metric, { color: colors.textSecondary }]}>
                    {line.key === 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT'
                      ? `${translate("admin.dailyReconciliation.created", isSw ? 'sw' : 'en')}: ${formatTzs(line.payableCreatedTzs ?? line.expectedTzs)}`
                      : `${translate("admin.dailyReconciliation.expected", isSw ? 'sw' : 'en')}: ${formatTzs(line.expectedTzs)}`}
                  </Text>
                  <Text style={[styles.metric, { color: colors.textSecondary }]}>
                    {line.key === 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT'
                      ? `${translate("admin.dailyReconciliation.paidOut", isSw ? 'sw' : 'en')}: ${formatTzs(line.paidOutTzs ?? line.actualTzs)}`
                      : `${translate("admin.dailyReconciliation.ledger", isSw ? 'sw' : 'en')}: ${formatTzs(line.actualTzs)}`}
                  </Text>
                </View>

                {line.affectedOrders.length > 0 ? (
                  <View style={styles.diffList}>
                    {line.affectedOrders.map((o, idx) => (
                      <Text key={`${line.key}-${idx}`} style={styles.diffItem}>
                        • {o.orderNumber || o.orderId || o.paymentId || o.payoutId || o.batchId}: {formatTzs(o.differenceTzs)}{' '}{translate("admin.ui.exp")}{' '}{formatTzs(o.expectedTzs)}{' '}{translate("admin.ui.vs")}{' '}{formatTzs(o.actualTzs)})
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  center: { padding: 24, alignItems: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  sub: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  exportText: { color: Colors.white, fontWeight: '800', fontSize: Typography.caption.fontSize },
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  dateInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, width: 120, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, padding: 12 },
  lineCard: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  lineTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', flex: 1 },
  metricsRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  metric: { fontSize: Typography.caption.fontSize, fontWeight: '600' },
  badgeGreen: { backgroundColor: Colors.successLight, color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeRed: { backgroundColor: Colors.errorLight, color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  diffList: { marginTop: 4, gap: 3, backgroundColor: Colors.errorLight, borderRadius: 8, padding: 8 },
  diffItem: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  error: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  okMsg: { color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
