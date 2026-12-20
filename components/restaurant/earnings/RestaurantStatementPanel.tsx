import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Share,
  ScrollView,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { CommissionInvoicesCard } from './CommissionInvoicesCard';
import { formatDateOnly as formatDate, formatMoney as formatTzs } from '../../../utils/format';
import { addEatDays, endOfEatMonth, serverNow, startOfEatMonth } from '../../../utils/eatTime';
import {
  RestaurantBalanceRepository,
  RestaurantStatementPage,
  RestaurantStatementRow,
} from '../../../repositories/restaurantBalance.repository';
import {
  buildMonthlyStatementHtml,
  getStatementEntryLabel,
} from '../../../utils/monthlyStatementHtml';

type StatementRange = 'THIS_MONTH' | 'LAST_MONTH' | '30_DAYS' | '90_DAYS';

interface Props {
  restaurantId: string;
  restaurantName?: string;
  language: 'en' | 'sw';
}

function getRangeBounds(range: StatementRange): { fromIso: string; toIso: string } {
  const now = new Date(serverNow());
  if (range === 'THIS_MONTH') {
    const start = startOfEatMonth(now);
    return { fromIso: start.toISOString(), toIso: now.toISOString() };
  }
  if (range === 'LAST_MONTH') {
    const thisMonthStart = startOfEatMonth(now);
    const prevMonthRef = new Date(thisMonthStart.getTime() - 1000);
    const start = startOfEatMonth(prevMonthRef);
    const end = endOfEatMonth(prevMonthRef);
    return { fromIso: start.toISOString(), toIso: end.toISOString() };
  }
  const days = range === '30_DAYS' ? 30 : 90;
  const start = addEatDays(now, -days);
  return { fromIso: start.toISOString(), toIso: now.toISOString() };
}

export const RestaurantStatementPanel: React.FC<Props> = ({
  restaurantId,
  restaurantName = 'MloHub Partner',
  language,
}) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [range, setRange] = useState<StatementRange>('THIS_MONTH');
  const [page, setPage] = useState<RestaurantStatementPage | null>(null);
  const [rows, setRows] = useState<RestaurantStatementRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fiscalReceipts, setFiscalReceipts] = useState<
    Awaited<ReturnType<typeof RestaurantBalanceRepository.getFiscalReceipts>>
  >([]);

  const loadStatement = useCallback(
    async (selectedRange: StatementRange, append = false, cursorAt?: string | null, cursorId?: string | null) => {
      if (!restaurantId) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const { fromIso, toIso } = getRangeBounds(selectedRange);
        const result = await RestaurantBalanceRepository.getStatement({
          restaurantId,
          fromIso,
          toIso,
          cursorAt,
          cursorId,
          limit: 40,
        });
        setPage(result);
        setRows((prev) => (append ? [...prev, ...(result.rows || [])] : result.rows || []));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load statement';
        showToast(msg, 'error');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [restaurantId, showToast]
  );

  useEffect(() => {
    loadStatement(range, false);
    if (restaurantId) {
      RestaurantBalanceRepository.getFiscalReceipts(restaurantId)
        .then(setFiscalReceipts)
        .catch(() => setFiscalReceipts([]));
    }
  }, [range, loadStatement, restaurantId]);

  const handlePrintStatement = async () => {
    if (!page) return;
    const html = buildMonthlyStatementHtml({
      restaurantName,
      statement: page,
      rows,
      language,
    });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window.open('', '_blank', 'width=900,height=700');
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        win.print();
        showToast(translate('restaurant.statement.printPrepared', language), 'success');
        return;
      }
    }
    try {
      await Share.share({
        title: translate('restaurant.statement.title', language),
        message: html,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.container}>
      <View style={styles.toolbar}>
        <View style={styles.chipsRow}>
          {(['THIS_MONTH', 'LAST_MONTH', '30_DAYS', '90_DAYS'] as const).map((r) => {
            const active = range === r;
            const labelKey =
              r === 'THIS_MONTH'
                ? 'restaurant.statement.thisMonth'
                : r === 'LAST_MONTH'
                  ? 'restaurant.statement.lastMonth'
                  : r === '30_DAYS'
                    ? 'restaurant.statement.last30Days'
                    : 'restaurant.statement.last90Days';
            return (
              <TouchableOpacity
                key={r}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setRange(r)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {translate(labelKey, language)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity style={styles.printBtn} onPress={handlePrintStatement} disabled={!page}>
          <Ionicons name="print-outline" size={16} color={colors.primary} />
          <Text style={styles.printBtnText}>{translate('restaurant.statement.printMonthly', language)}</Text>
        </TouchableOpacity>
      </View>

      {page ? (
        <View style={styles.summaryStrip}>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>{translate('restaurant.statement.openingBalance', language)}</Text>
            <Text style={styles.summaryVal}>{formatTzs(page.opening_balance_tzs)}</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>{translate('restaurant.statement.closingBalance', language)}</Text>
            <Text style={styles.summaryVal}>{formatTzs(page.closing_balance_tzs)}</Text>
          </View>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="document-text-outline" size={28} color={colors.textMuted} />
          <Text style={styles.emptyText}>{translate('restaurant.statement.empty', language)}</Text>
        </View>
      ) : (
        <View style={styles.listCard}>
          {rows.map((row) => {
            const positive = row.signed_amount_tzs >= 0;
            const sign = positive ? '+' : '-';
            const label = row.description || getStatementEntryLabel(row.entry_type, language);
            return (
              <View key={row.id} style={styles.rowItem}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowDate}>{formatDate(row.occurred_at, language)}</Text>
                  <Text style={styles.rowDesc}>{label}</Text>
                  {row.order_id ? <Text style={styles.rowRef}>{row.order_id}</Text> : null}
                </View>
                <View style={styles.rowNumbers}>
                  <Text style={[styles.rowAmount, { color: positive ? colors.success : colors.danger }]}>
                    {sign}
                    {formatTzs(Math.abs(row.signed_amount_tzs))}
                  </Text>
                  <Text style={styles.rowRunning}>
                    {translate('restaurant.statement.balanceValue', language, {
                      amount: formatTzs(row.running_balance_tzs),
                    })}
                  </Text>
                </View>
              </View>
            );
          })}

          {page?.has_more ? (
            <TouchableOpacity
              style={styles.loadMoreBtn}
              disabled={loadingMore}
              onPress={() => loadStatement(range, true, page.next_cursor_at, page.next_cursor_id)}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={styles.loadMoreText}>{translate('restaurant.statement.loadMore', language)}</Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      <CommissionInvoicesCard restaurantId={restaurantId} />

      <View style={styles.listCard}>
        <Text style={styles.rowDesc}>{translate('payments.fiscal.statementTitle', language)}</Text>
        {fiscalReceipts.length === 0 ? (
          <Text style={styles.rowRunning}>{translate('payments.fiscal.statementEmpty', language)}</Text>
        ) : (
          fiscalReceipts.map((fr) => (
            <View key={fr.id} style={styles.rowItem}>
              <View style={styles.rowMain}>
                <Text style={styles.rowDate}>
                  {fr.receipt_number || fr.source_id} · {formatDate(fr.created_at, language)}
                </Text>
                <Text style={styles.rowDesc} selectable>
                  {translate('payments.fiscal.verificationCode', language)}: {fr.verification_code || fr.status}
                </Text>
              </View>
              {fr.qr_payload ? (
                <TouchableOpacity onPress={() => Linking.openURL(fr.qr_payload!).catch(() => {})}>
                  <Text style={[styles.loadMoreText, { textDecorationLine: 'underline' }]}>
                    {translate('payments.fiscal.verifyLink', language)}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { paddingBottom: 32, gap: 12 },
    toolbar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
    },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    chipTextActive: { color: colors.white },
    printBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.card,
    },
    printBtnText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary },
    summaryStrip: { flexDirection: 'row', gap: 10 },
    summaryBox: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
    },
    summaryLabel: { fontSize: Typography.caption.fontSize, color: colors.textSecondary, fontWeight: '600' },
    summaryVal: { fontSize: Typography.heading3.fontSize, color: colors.textPrimary, fontWeight: '800', marginTop: 4 },
    center: { padding: 32, alignItems: 'center' },
    emptyBox: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 28,
      alignItems: 'center',
      gap: 8,
    },
    emptyText: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary },
    listCard: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    rowItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 12,
      padding: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    rowMain: { flex: 1, gap: 2 },
    rowDate: { fontSize: Typography.metadata.fontSize, color: colors.textMuted, fontWeight: '600' },
    rowDesc: { fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, fontWeight: '700' },
    rowRef: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary },
    rowNumbers: { alignItems: 'flex-end', gap: 2 },
    rowAmount: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
    rowRunning: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary },
    loadMoreBtn: { padding: 14, alignItems: 'center' },
    loadMoreText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.primary },
  });
