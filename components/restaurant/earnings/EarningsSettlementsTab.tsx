import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { formatTzs } from '../../../utils/formatters';
import { Badge } from '../../ui/Badge';
import { EmptyState } from '../../ui/EmptyState';
import { MerchantSettlement } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';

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
        return <Badge label={language === 'sw' ? 'Imelipwa' : 'Paid'} variant="success" size="sm" />;
      case 'PENDING_APPROVAL':
      case 'CALCULATED':
      case 'UNDER_REVIEW':
        return <Badge label={language === 'sw' ? 'Inasubiri Idhini' : 'Pending Approval'} variant="warning" size="sm" />;
      case 'APPROVED':
        return <Badge label={language === 'sw' ? 'Imeidhinishwa' : 'Approved'} variant="info" size="sm" />;
      case 'PAYOUT_PENDING':
      case 'PROCESSING':
        return <Badge label={language === 'sw' ? 'Inashughulikiwa' : 'Processing'} variant="warning" size="sm" />;
      case 'FAILED':
        return <Badge label={language === 'sw' ? 'Imeshindwa' : 'Failed'} variant="error" size="sm" />;
      default:
        return <Badge label={status} variant="neutral" size="sm" />;
    }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
      {settlements.length === 0 ? (
        <EmptyState
          title={language === 'sw' ? 'Hakuna Taarifa ya Marekebisho' : 'No Settlements Calculated'}
          message={
            language === 'sw'
              ? 'Marekebisho rasmi ya uhasibu yanayotayarishwa na jukwaa yataonekana hapa.'
              : 'Reconciled settlement periods prepared by platform finance will appear here.'
          }
          icon="briefcase-outline"
        />
      ) : (
        settlements.map((s) => (
          <View key={s.id} style={styles.settlementCard}>
            <View style={styles.settlementHeader}>
              <View>
                <Text style={styles.settlementRef}>Ref: {s.reference}</Text>
                <Text style={styles.settlementPeriod}>
                  {s.settlementDate || `${new Date(s.periodStart).toLocaleDateString()} – ${new Date(s.periodEnd).toLocaleDateString()}`}
                </Text>
                {s.status !== 'PAID' && s.status !== 'CANCELLED' ? (
                  <Text style={[styles.settlementPeriod, { color: colors.primary, fontWeight: '700' }]}>
                    {language === 'sw' ? 'Inatarajiwa kulipwa: ' : 'Expected payout: '}
                    {s.expectedPayoutDate ||
                      new Date(new Date(s.periodEnd).getTime() + 86400 * 1000).toLocaleDateString([], {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                  </Text>
                ) : null}
              </View>
              {getSettlementBadge(s.status)}
            </View>

            <View style={styles.txAmountsGrid}>
              <View>
                <Text style={styles.txAmtLabel}>Gross</Text>
                <Text style={styles.txAmtVal}>{formatTzs(Number(s.grossSalesTzs))}</Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>Commission</Text>
                <Text style={[styles.txAmtVal, { color: colors.textMuted }]}>-{formatTzs(Number(s.platformFeesTzs))}</Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>Adjustments</Text>
                <Text style={[styles.txAmtVal, { color: colors.warning }]}>
                  -{formatTzs(Number(s.refundAdjustmentsTzs) + Number(s.disputeAdjustmentsTzs) + Number(s.otherAdjustmentsTzs))}
                </Text>
              </View>
              <View>
                <Text style={styles.txAmtLabel}>Net Payable</Text>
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
