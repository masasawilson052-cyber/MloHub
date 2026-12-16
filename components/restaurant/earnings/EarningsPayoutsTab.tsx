import { Typography } from '../../../theme/typography';
import { formatDateTime, formatDateOnly } from '../../../utils/format';
import { serverNow } from '../../../utils/eatTime';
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
import { translate } from '../../../i18n/translate';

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
          {translate("restaurant.earningsPayouts.payoutReceivingDestinations", language)}
        </Text>
        <Text style={styles.cardSectionSub}>
          {translate("restaurant.earningsPayouts.maskedMobileMoneyAnd", language)}
        </Text>
      </View>

      {isOwnerOrFinance && (
        <TouchableOpacity style={payoutStyles.addDestBtn} onPress={onOpenAddModal} activeOpacity={0.8}>
          <Ionicons name="add-circle" size={16} color={colors.onPrimary} />
          <Text style={payoutStyles.addDestBtnText}>{translate("restaurant.earningsPayouts.addDestination", language)}</Text>
        </TouchableOpacity>
      )}
    </View>

    {destinations.length === 0 ? (
      <View style={payoutStyles.noDestCard}>
        <Ionicons name="warning-outline" size={28} color={colors.warning} />
        <Text style={payoutStyles.noDestTitle}>
          {translate("restaurant.earningsPayouts.noPayoutDestinationRegistered", language)}
        </Text>
        <Text style={payoutStyles.noDestSub}>
          {translate("restaurant.earningsPayouts.addAVerifiedMobile", language)}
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
                {d.isDefault && <Badge label={translate("restaurant.earningsPayouts.default", language)} variant="info" size="sm" />}
                <Badge
                  label={
                    d.verificationStatus === 'VERIFIED'
                      ? (translate("restaurant.earningsPayouts.verified", language))
                      : (translate("restaurant.earningsPayouts.pendingVerification", language))
                  }
                  variant={d.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                  size="sm"
                />
              </View>
              <Text style={payoutStyles.destMaskedNumber}>{d.maskedAccountIdentifier}</Text>
              <Text style={payoutStyles.destAccountName}>{d.accountName}</Text>
              {d.eligibleForPayoutAt && new Date(d.eligibleForPayoutAt).getTime() > serverNow() ? (
                <Text style={{ color: colors.warning, fontSize: Typography.caption.fontSize, fontWeight: '700', marginTop: 2 }}>
                  {translate("restaurant.earningsPayouts.24hSecurityCoolingUntil", language, { v0: formatDateTime(d.eligibleForPayoutAt, 'en') })}
                </Text>
              ) : null}
            </View>
          </View>

          {isOwnerOrFinance && (
            <View style={payoutStyles.destActions}>
              {!d.isDefault && d.verificationStatus === 'VERIFIED' && (
                <TouchableOpacity style={payoutStyles.destActionBtn} onPress={() => onSetDefault(d.id)}>
                  <Text style={payoutStyles.destActionText}>{translate("restaurant.earningsPayouts.setDefault", language)}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={payoutStyles.destActionBtn} onPress={() => onReplace(d)}>
                <Text style={payoutStyles.destActionText}>{translate("restaurant.earningsPayouts.replace", language)}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[payoutStyles.destActionBtn, { borderColor: colors.danger }]}
                onPress={() => onDisable(d.id)}
              >
                <Text style={[payoutStyles.destActionText, { color: colors.danger }]}>
                  {translate("restaurant.earningsPayouts.disable", language)}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))
    )}

    <Text style={[styles.cardSectionHeading, { marginTop: Spacing.lg }]}>
      {translate("restaurant.earningsPayouts.disbursementHistory", language)}
    </Text>

    {payouts.length === 0 ? (
      <EmptyState
        title={translate("restaurant.earningsPayouts.zeroHistoricalPayouts", language)}
        message={
          translate("restaurant.earningsPayouts.completedProviderDisbursementsWill", language)
        }
        icon="card-outline"
      />
    ) : (
      payouts.map((p) => {
        const isPaid = p.status === 'SUCCESS' || p.status === 'COMPLETED' || p.status === 'PAID';
        const paidDate = formatDateOnly(p.completedAt || p.requestedAt, 'en');
        const summaryLine = isPaid
          ? translate("restaurant.earningsPayouts.paidOnTo", language, { v0: paidDate, v1: p.providerSnapshot, v2: p.maskedIdentifierSnapshot })
          : `${p.providerSnapshot} • ${p.maskedIdentifierSnapshot} (${p.accountNameSnapshot})`;
        return (
          <View key={p.id} style={payoutStyles.payoutCard}>
            <View style={payoutStyles.payoutTop}>
              <View style={{ flex: 1 }}>
                <Text style={payoutStyles.payoutId}>{summaryLine}</Text>
                <Text style={payoutStyles.payoutDestInfo}>
                  {p.accountNameSnapshot}
                  {p.providerReference
                    ? ` • ${translate("restaurant.earningsPayouts.ref", language)}: ${p.providerReference}`
                    : ` • #${p.id.slice(0, 8)}`}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={payoutStyles.payoutAmount}>{formatTzs(Number(p.amountTzs))}</Text>
                <Badge
                  label={isPaid ? (translate("restaurant.earningsPayouts.paid", language)) : p.status}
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
