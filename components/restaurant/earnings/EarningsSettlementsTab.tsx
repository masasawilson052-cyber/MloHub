import { formatDateOnly } from '../../../utils/format';
import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { formatTzs } from '../../../utils/formatters';
import { Badge } from '../../ui/Badge';
import { EmptyState } from '../../ui/EmptyState';
import { MerchantSettlement } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: EarningsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  settlements: MerchantSettlement[];
}

export const EarningsSettlementsTab: React.FC<Props> = ({
  styles,
  colors,
  language,
  settlements,
}) => {
  const getSettlementBadge = (status: string) => {
    switch (status) {
      case 'PAID':
        return <Badge label={translate("restaurant.earningsPayouts.paid", language)} variant="success" size="sm" />;
      case 'PENDING_APPROVAL':
      case 'CALCULATED':
      case 'UNDER_REVIEW':
        return <Badge label={translate("restaurant.earningsSettlements.pendingApproval", language)} variant="warning" size="sm" />;
      case 'APPROVED':
        return <Badge label={translate("restaurant.earningsSettlements.approved", language)} variant="info" size="sm" />;
      case 'PAYOUT_PENDING':
      case 'PROCESSING':
        return <Badge label={translate("restaurant.earningsSettlements.processing", language)} variant="warning" size="sm" />;
      case 'FAILED':
        return <Badge label={translate("restaurant.earningsSettlements.failed", language)} variant="error" size="sm" />;
      default:
        return <Badge label={status} variant="neutral" size="sm" />;
    }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
      {settlements.length === 0 ? (
        <EmptyState
          title={translate("restaurant.earningsSettlements.noSettlementsCalculated", language)}
          message={
            translate("restaurant.earningsSettlements.reconciledSettlementPeriodsPrepared", language)
          }
          icon="briefcase-outline"
        />
      ) : (
        settlements.map((s) => (
          <View key={s.id} style={styles.settlementCard}>
            <View style={styles.settlementHeader}>
              <View>
                <Text style={styles.settlementRef}>{translate("common.ui.ref")}{' '}{s.reference}</Text>
                <Text style={styles.settlementPeriod}>
                  {s.settlementDate || `${formatDateOnly(s.periodStart, 'en')} – ${formatDateOnly(s.periodEnd, 'en')}`}
                </Text>
                {s.status !== 'PAID' && s.status !== 'CANCELLED' ? (
                  <Text style={[styles.settlementPeriod, { color: colors.primary, fontWeight: '700' }]}>
                    {translate("restaurant.earningsSettlements.expectedPayout", language)}
                    {s.expectedPayoutDate ||
                      formatDateOnly(new Date(s.periodEnd).getTime() + 86400 * 1000, 'en')}
                  </Text>
                ) : null}
              </View>
              {getSettlementBadge(s.status)}
            </View>

            <View style={styles.txAmountsGrid}>
              <View>
                <Text style={styles.txAmtLabel}>{translate("portal.ui.gross")}</Text>
                <Text style={styles.txAmtVal}>{formatTzs(Number(s.grossSalesTzs))}</Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>{translate("portal.ui.commission")}</Text>
                <Text style={[styles.txAmtVal, { color: colors.textMuted }]}>-{formatTzs(Number(s.platformFeesTzs))}</Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>{translate("portal.ui.adjustments")}</Text>
                <Text style={[styles.txAmtVal, { color: colors.warning }]}>
                  -{formatTzs(Number(s.refundAdjustmentsTzs) + Number(s.disputeAdjustmentsTzs) + Number(s.otherAdjustmentsTzs))}
                </Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>{translate("portal.ui.netPayable")}</Text>
                <Text style={[styles.txAmtVal, { color: colors.success, fontWeight: '700' }]}>
                  {formatTzs(Number(s.netPayableTzs))}
                </Text>
              </View>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
};
