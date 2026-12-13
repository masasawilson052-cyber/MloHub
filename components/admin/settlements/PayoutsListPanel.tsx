import { formatDateTime } from '../../../utils/format';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import type { MerchantPayout } from '../../../types/domain';
import { translate } from '../../../i18n/translate';

interface Props {
  payouts: MerchantPayout[];
  language: 'en' | 'sw';
  onOpenRetry: (p: MerchantPayout) => void;
}

export const PayoutsListPanel: React.FC<Props> = ({ payouts, language, onOpenRetry }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';

  if (payouts.length === 0) {
    return (
      <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
          {translate("admin.payoutsList.noPayoutsMatchThe", isSw ? 'sw' : 'en')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {payouts.map((p) => {
        const isPaid = p.status === 'SUCCESS' || p.status === 'COMPLETED' || p.status === 'PAID';
        const isFailed = p.status === 'FAILED';
        return (
          <View key={p.id} style={[styles.card, { backgroundColor: colors.card, borderColor: isFailed ? '#DC2626' : colors.border }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>
                  {p.providerSnapshot} · {p.maskedIdentifierSnapshot} ({p.accountNameSnapshot})
                </Text>
                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                  {p.restaurantId} · {formatDateTime(p.completedAt || p.requestedAt, 'en')}
                  {p.providerReference ? ` · Ref: ${p.providerReference}` : ''}
                </Text>
                {p.requiresSuperAdmin ? (
                  <Text style={styles.tag}>
                    {translate("admin.payoutsList.releasedBySuperAdmin", isSw ? 'sw' : 'en')}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[styles.amount, { color: colors.textPrimary }]}>{formatTzs(Number(p.amountTzs || 0))}</Text>
                <Text style={isPaid ? styles.badgeGreen : isFailed ? styles.badgeRed : styles.badgeAmber}>
                  {p.status}
                </Text>
              </View>
            </View>

            {p.failureReason ? <Text style={styles.err}>{p.failureReason}</Text> : null}

            {isFailed ? (
              <TouchableOpacity style={styles.retryBtn} onPress={() => onOpenRetry(p)}>
                <Text style={styles.retryText}>{translate("admin.payoutsList.retryPayout", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  empty: { borderWidth: 1, borderRadius: 12, padding: 20, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  title: { fontSize: 13, fontWeight: '800' },
  meta: { fontSize: 11, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '900' },
  tag: { color: '#7C3AED', fontSize: 11, fontWeight: '700', marginTop: 2 },
  badgeGreen: { backgroundColor: '#DCFCE7', color: '#15803D', fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeRed: { backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeAmber: { backgroundColor: '#FFF7ED', color: '#C2410C', fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  err: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
  retryBtn: { alignSelf: 'flex-start', backgroundColor: '#EA580C', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  retryText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
});
