import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { translate } from '../../i18n/translate';
import { formatDateTime, formatMoney } from '../../utils/format';
import {
  CustomerPaymentHistoryItem,
  CustomerRefundHistoryItem,
} from '../../repositories/receipts.repository';
import { RefundTimelineCard } from '../orders/RefundTimelineCard';

interface Props {
  filter: 'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED' | 'REFUNDS' | 'RECEIPTS';
  payments: CustomerPaymentHistoryItem[];
  refunds: CustomerRefundHistoryItem[];
  language: 'en' | 'sw';
  onOpenReceipt: (payment: CustomerPaymentHistoryItem) => void;
}

export const PaymentsHistoryList: React.FC<Props> = ({
  filter,
  payments,
  refunds,
  language,
  onOpenReceipt,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (filter === 'REFUNDS') {
    if (refunds.length === 0) {
      return <Text style={styles.empty}>{translate('payments.history.empty', language)}</Text>;
    }
    return (
      <View style={styles.list}>
        {refunds.map((rf) => (
          <View key={rf.id} style={styles.refundWrap}>
            {rf.restaurant_name ? <Text style={styles.restName}>{rf.restaurant_name}</Text> : null}
            <RefundTimelineCard
              refund={{
                id: rf.id,
                status: rf.status as never,
                amountTzs: rf.amount_tzs,
                requestedAt: rf.requested_at,
                approvedAt: rf.approved_at ?? undefined,
                sentToProviderAt: rf.sent_to_provider_at ?? undefined,
                confirmedAt: rf.confirmed_by_provider_at ?? undefined,
                providerRefundReference: rf.provider_refund_reference ?? undefined,
                expectedArrivalHours: rf.expected_arrival_hours ?? 24,
              }}
              fallbackAmountTzs={rf.amount_tzs}
              language={language}
            />
          </View>
        ))}
      </View>
    );
  }

  if (payments.length === 0) {
    return <Text style={styles.empty}>{translate('payments.history.empty', language)}</Text>;
  }

  return (
    <View style={styles.list}>
      {payments.map((p) => {
        const isSuccess = p.status === 'SUCCESS';
        return (
          <View key={p.id} style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.restName}>{p.restaurant_name || 'MloHub'}</Text>
                <Text style={styles.meta}>
                  {`${p.method_code || p.payment_method}${p.masked_phone ? ` · ${p.masked_phone}` : ''}`}
                </Text>
                <Text style={styles.meta}>{formatDateTime(p.paid_at || p.created_at, language)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[styles.amount, { color: isSuccess ? colors.success : colors.textPrimary }]}>
                  {formatMoney(p.amount_tzs)}
                </Text>
                <Text style={styles.statusTag}>{p.status}</Text>
              </View>
            </View>

            {p.receipt_number || isSuccess ? (
              <TouchableOpacity style={styles.receiptBtn} onPress={() => onOpenReceipt(p)}>
                <Ionicons name="receipt-outline" size={15} color={colors.primary} />
                <Text style={styles.receiptBtnText}>
                  {p.receipt_number || translate('payments.receipt.viewReceipt', language)}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    list: { gap: 10 },
    empty: { textAlign: 'center', color: colors.textSecondary, padding: 28, fontSize: Typography.bodySmall.fontSize },
    card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8 },
    refundWrap: { gap: 6 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
    restName: { fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary },
    meta: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary },
    amount: { fontSize: Typography.body.fontSize, fontWeight: '800' },
    statusTag: { fontSize: Typography.metadata.fontSize, fontWeight: '700', color: colors.textSecondary },
    receiptBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.primary },
    receiptBtnText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary },
  });
