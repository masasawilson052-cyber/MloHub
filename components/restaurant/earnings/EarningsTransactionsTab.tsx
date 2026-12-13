import { Typography } from '../../../theme/typography';
import { formatDateOnly } from '../../../utils/format';
import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { formatTzs } from '../../../utils/formatters';
import { Badge } from '../../ui/Badge';
import { EmptyState } from '../../ui/EmptyState';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';
import { EarningsRecord } from '../EarningsOverview';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: EarningsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  txFilter: 'ALL' | 'SUCCESS' | 'PENDING';
  onChangeTxFilter: (filter: 'ALL' | 'SUCCESS' | 'PENDING') => void;
  filteredTx: EarningsRecord[];
}

export const EarningsTransactionsTab: React.FC<Props> = ({
  styles,
  colors,
  language,
  txFilter,
  onChangeTxFilter,
  filteredTx,
}) => (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
    <View style={styles.txFilterRow}>
      {(['ALL', 'SUCCESS', 'PENDING'] as const).map((f) => (
        <TouchableOpacity
          key={f}
          style={[styles.presetChip, txFilter === f && styles.presetChipActive]}
          onPress={() => onChangeTxFilter(f)}
        >
          <Text style={[styles.presetChipText, txFilter === f && styles.presetChipTextActive]}>
            {f === 'ALL' ? 'All Orders' : f === 'SUCCESS' ? 'Successful' : 'Pending'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>

    {filteredTx.length === 0 ? (
      <EmptyState
        title={translate("restaurant.earningsTransactions.noPaymentActivityYet", language)}
        message={
          translate("restaurant.earningsTransactions.customerPaymentsAndFee", language)
        }
        icon="receipt-outline"
      />
    ) : (
      filteredTx.map((tx) => (
        <View key={tx.orderId} style={styles.txCard}>
          <View style={styles.txCardHeader}>
            <View>
              <Text style={styles.txOrderNum}>{translate("portal.ui.order")}{tx.orderNumber}</Text>
              <Text style={styles.txDate}>
                {formatDateOnly(tx.createdAt, 'en')}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Badge
                label={tx.paymentStatus === 'SUCCESS' ? 'Payment successful' : tx.paymentStatus}
                variant={tx.paymentStatus === 'SUCCESS' ? 'success' : 'warning'}
                size="sm"
              />
              <Text style={styles.txProviderTag}>{tx.paymentProvider || 'Mobile Money'}</Text>
            </View>
          </View>

          <View style={styles.txAmountsGrid}>
            <View>
              <Text style={styles.txAmtLabel}>{translate("restaurant.earningsTransactions.foodTotal", language)}</Text>
              <Text style={styles.txAmtVal}>
                {formatTzs(tx.foodTotalTzs ?? (tx.grossAmountTzs - (tx.deliveryFeeTzs || 0)))}
              </Text>
            </View>
            <View>
              <Text style={styles.txAmtLabel}>
                {tx.commissionReason === 'NEW_RESTAURANT_FREE_MONTH'
                  ? '0% — welcome month'
                  : `Commission (${typeof tx.commissionBps === 'number' ? (tx.commissionBps / 100).toFixed(0) : '0'}%)`}
              </Text>
              <Text style={[styles.txAmtVal, { color: colors.textMuted }]}>
                {tx.commissionReason === 'NEW_RESTAURANT_FREE_MONTH'
                  ? 'TZS 0'
                  : `-${formatTzs(tx.platformFeeTzs)}`}
              </Text>
              {tx.commissionReason === 'NEW_RESTAURANT_FREE_MONTH' && tx.freeMonthEndDate ? (
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.success }}>
                  {translate("restaurant.earningsTransactions.until", language)}{tx.freeMonthEndDate}
                </Text>
              ) : null}
            </View>
            {(tx.deliveryFeeTzs || 0) > 0 && (
              <View>
                <Text style={styles.txAmtLabel}>
                  {translate("restaurant.earningsTransactions.deliveryFeePaidTo", language)}
                </Text>
                <Text style={[styles.txAmtVal, { color: colors.primary, fontWeight: '600' }]}>
                  +{formatTzs(tx.deliveryFeeTzs || 0)}
                </Text>
              </View>
            )}
            {(tx.refundTzs || 0) > 0 && (
              <View>
                <Text style={styles.txAmtLabel}>{translate("restaurant.earningsTransactions.refund", language)}</Text>
                <Text style={[styles.txAmtVal, { color: colors.danger }]}>-{formatTzs(tx.refundTzs || 0)}</Text>
              </View>
            )}
            <View>
              <Text style={styles.txAmtLabel}>{translate("restaurant.earningsTransactions.netToReceive", language)}</Text>
              <Text style={[styles.txAmtVal, { color: colors.success, fontWeight: '700' }]}>
                {formatTzs(tx.netPayoutTzs)}
              </Text>
            </View>
          </View>
        </View>
      ))
    )}
  </ScrollView>
);
