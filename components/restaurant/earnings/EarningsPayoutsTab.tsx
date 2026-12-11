import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { formatTzs } from '../../../utils/formatters';
import { Badge } from '../../ui/Badge';
import { EmptyState } from '../../ui/EmptyState';
import { MerchantPayout, MerchantPayoutDestination } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { EarningsStyles } from './earningsStyles';
import { EarningsPayoutStyles } from './earningsModalStyles';

interface Props {
  styles: EarningsStyles;
  payoutStyles: EarningsPayoutStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  isOwnerOrFinance: boolean;
  destinations: MerchantPayoutDestination[];
  payouts: MerchantPayout[];
  onOpenAddModal: () => void;
  onSetDefault: (destId: string) => void;
  onReplace: (dest: MerchantPayoutDestination) => void;
  onDisable: (destId: string) => void;
}

export const EarningsPayoutsTab: React.FC<Props> = ({
  styles,
  payoutStyles,
  colors,
  language,
  isOwnerOrFinance,
  destinations,
  payouts,
  onOpenAddModal,
  onSetDefault,
  onReplace,
  onDisable,
}) => (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollList}>
    <View style={payoutStyles.sectionHeaderRow}>
      <View>
        <Text style={styles.cardSectionHeading}>
          {language === 'sw' ? 'Akaunti za Kupokelea Malipo' : 'Payout Receiving Destinations'}
        </Text>
        <Text style={styles.cardSectionSub}>
          {language === 'sw'
            ? 'Namba za simu au benki zilizothibitishwa kwa ajili ya kuhamishiwa fedha za mauzo.'
            : 'Masked mobile money and bank destination accounts authorized for automated payouts.'}
        </Text>
      </View>

      {isOwnerOrFinance && (
        <TouchableOpacity style={payoutStyles.addDestBtn} onPress={onOpenAddModal} activeOpacity={0.8}>
          <Ionicons name="add-circle" size={16} color={colors.onPrimary} />
          <Text style={payoutStyles.addDestBtnText}>{language === 'sw' ? 'Ongeza Akaunti' : 'Add Destination'}</Text>
        </TouchableOpacity>
      )}
    </View>

    {destinations.length === 0 ? (
      <View style={payoutStyles.noDestCard}>
        <Ionicons name="warning-outline" size={28} color={colors.warning} />
        <Text style={payoutStyles.noDestTitle}>
          {language === 'sw' ? 'Hakuna Akaunti ya Malipo' : 'No Payout Destination Registered'}
        </Text>
        <Text style={payoutStyles.noDestSub}>
          {language === 'sw'
            ? 'Ongeza namba ya M-Pesa, Airtel Money, au akaunti ya benki ili kupokea fedha zako za mauzo.'
            : 'Add a verified mobile money or bank account to receive automated settlements.'}
        </Text>
      </View>
    ) : (
      destinations.map((d) => (
        <View key={d.id} style={payoutStyles.destCard}>
          <View style={payoutStyles.destLeft}>
            <View style={payoutStyles.destIconCircle}>
              <Ionicons
                name={d.destinationType === 'MOBILE_MONEY' ? 'phone-portrait-outline' : 'business-outline'}
                size={20}
                color={colors.primary}
              />
            </View>
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={payoutStyles.destProviderName}>{d.provider}</Text>
                {d.isDefault && <Badge label={language === 'sw' ? 'Kuu' : 'Default'} variant="info" size="sm" />}
                <Badge
                  label={
                    d.verificationStatus === 'VERIFIED'
                      ? (language === 'sw' ? 'Imethibitishwa' : 'Verified')
                      : (language === 'sw' ? 'Inasubiri uthibitisho' : 'Pending verification')
                  }
                  variant={d.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                  size="sm"
                />
              </View>
              <Text style={payoutStyles.destMaskedNumber}>{d.maskedAccountIdentifier}</Text>
              <Text style={payoutStyles.destAccountName}>{d.accountName}</Text>
              {d.eligibleForPayoutAt && new Date(d.eligibleForPayoutAt).getTime() > Date.now() ? (
                <Text style={{ color: '#B45309', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                  {language === 'sw'
                    ? `Ulinzi wa saa 24 hadi ${new Date(d.eligibleForPayoutAt).toLocaleString()}`
                    : `24h security cooling until ${new Date(d.eligibleForPayoutAt).toLocaleString()}`}
                </Text>
              ) : null}
            </View>
          </View>

          {isOwnerOrFinance && (
            <View style={payoutStyles.destActions}>
              {!d.isDefault && d.verificationStatus === 'VERIFIED' && (
                <TouchableOpacity style={payoutStyles.destActionBtn} onPress={() => onSetDefault(d.id)}>
                  <Text style={payoutStyles.destActionText}>{language === 'sw' ? 'Weka Kuu' : 'Set Default'}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={payoutStyles.destActionBtn} onPress={() => onReplace(d)}>
                <Text style={payoutStyles.destActionText}>{language === 'sw' ? 'Badilisha' : 'Replace'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[payoutStyles.destActionBtn, { borderColor: colors.danger }]}
                onPress={() => onDisable(d.id)}
              >
                <Text style={[payoutStyles.destActionText, { color: colors.danger }]}>
                  {language === 'sw' ? 'Zima' : 'Disable'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))
    )}

    <Text style={[styles.cardSectionHeading, { marginTop: Spacing.lg }]}>
      {language === 'sw' ? 'Kumbukumbu ya Malipo Yaliyotumwa' : 'Disbursement History'}
    </Text>

    {payouts.length === 0 ? (
      <EmptyState
        title={language === 'sw' ? 'Hakuna Malipo Yaliyotumwa' : 'Zero Historical Payouts'}
        message={
          language === 'sw'
            ? 'Historia ya malipo yaliyotumwa kwenye simu au benki itaonekana hapa.'
            : 'Completed provider disbursements will be logged here.'
        }
        icon="card-outline"
      />
    ) : (
      payouts.map((p) => {
        const isPaid = p.status === 'SUCCESS' || p.status === 'COMPLETED' || p.status === 'PAID';
        const paidDate = new Date(p.completedAt || p.requestedAt).toLocaleDateString([], {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        const summaryLine = isPaid
          ? language === 'sw'
            ? `Imelipwa tarehe ${paidDate} kwenda ${p.providerSnapshot} ${p.maskedIdentifierSnapshot}`
            : `Paid on ${paidDate} to ${p.providerSnapshot} ${p.maskedIdentifierSnapshot}`
          : `${p.providerSnapshot} • ${p.maskedIdentifierSnapshot} (${p.accountNameSnapshot})`;
        return (
          <View key={p.id} style={payoutStyles.payoutCard}>
            <View style={payoutStyles.payoutTop}>
              <View style={{ flex: 1 }}>
                <Text style={payoutStyles.payoutId}>{summaryLine}</Text>
                <Text style={payoutStyles.payoutDestInfo}>
                  {p.accountNameSnapshot}
                  {p.providerReference
                    ? ` • ${language === 'sw' ? 'Kumb' : 'Ref'}: ${p.providerReference}`
                    : ` • #${p.id.slice(0, 8)}`}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={payoutStyles.payoutAmount}>{formatTzs(Number(p.amountTzs))}</Text>
                <Badge
                  label={isPaid ? (language === 'sw' ? 'Imelipwa' : 'Paid') : p.status}
                  variant={isPaid ? 'success' : p.status === 'FAILED' ? 'error' : 'warning'}
                  size="sm"
                />
              </View>
            </View>
          </View>
        );
      })
    )}
  </ScrollView>
);
