import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import {
  LiveOpsProblem,
  LiveOpsProblemType,
} from '../../../repositories/adminLiveOps.repository';
import { PendingLiveOpsAction } from './LiveOpsActionModal';
import { translate } from '../../../i18n/translate';
import { formatMoney, formatNumber } from '../../../utils/format';

interface Props {
  problem: LiveOpsProblem;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onInspectOrder: (orderId: string) => void;
  onTriggerAction: (action: PendingLiveOpsAction) => void;
}

const PROBLEM_LABELS: Record<LiveOpsProblemType, { en: string; sw: string }> = {
  PAYMENT_STUCK: { en: 'Payment Stuck', sw: 'Malipo Yamekwama' },
  ACCEPT_OVERDUE: { en: 'Accept Overdue', sw: 'Imepitiliza Kukubali' },
  READY_LATE: { en: 'Ready Late', sw: 'Imechelewa Kuiva' },
  PICKUP_WAITING: { en: 'Pickup Waiting', sw: 'Inasubiri Kuchukuliwa' },
  ISSUE_OPEN: { en: 'Open Issue', sw: 'Tatizo la Mteja' },
  REFUND_STUCK: { en: 'Refund Stuck (>24h)', sw: 'Marejesho Yamekwama (>24h)' },
};

export const LiveOpsProblemCard: React.FC<Props> = ({
  problem,
  language,
  colors,
  onInspectOrder,
  onTriggerAction,
}) => {
  const isSw = language === 'sw';
  const isRed = problem.severity === 'RED';
  const accent = isRed ? colors.danger : colors.warning;
  const softBg = isRed ? colors.dangerSoft : colors.warningSoft;
  const label = PROBLEM_LABELS[problem.problemType] || { en: problem.problemType, sw: problem.problemType };

  const durationText =
    problem.minutes >= 60
      ? `${Math.floor(problem.minutes / 60)}h ${problem.minutes % 60}m`
      : `${problem.minutes} ${translate("admin.liveOpsProblem.min", isSw ? 'sw' : 'en')}`;

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: Radii.md,
        borderWidth: 1.5,
        borderColor: accent,
        padding: 12,
        gap: 8,
      }}
    >
      {/* Top Row: Type pill + Duration + Order # */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ backgroundColor: softBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: accent }}>
              {isSw ? label.sw : label.en}
            </Text>
          </View>
          <View style={{ backgroundColor: accent, paddingHorizontal: 7, paddingVertical: 3, borderRadius: Radii.full }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
              {durationText}
            </Text>
          </View>
        </View>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          #{problem.orderNumber}
        </Text>
      </View>

      {/* Order & Restaurant Metadata (NO customer phone or address!) */}
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          {problem.restaurantName}
          {problem.branchName ? ` • ${problem.branchName}` : ''}
        </Text>
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
          {problem.orderStatus} • {problem.diningOption}{' '}{translate("admin.ui.tzs3")}{' '}{formatNumber(problem.totalTzs)}
          {problem.issueType ? ` • ${problem.issueType}` : ''}
        </Text>
      </View>

      {/* One-Tap Action Buttons */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
          onPress={() => onInspectOrder(problem.orderId)}
        >
          <Ionicons name="eye-outline" size={13} color={colors.textPrimary} />
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
            {translate("admin.liveOpsProblem.openOrder", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>

        {problem.branchContactPhone ? (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primarySoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
            onPress={() => void Linking.openURL(`tel:${problem.branchContactPhone}`)}
          >
            <Ionicons name="call-outline" size={13} color={colors.primary} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
              {translate("admin.liveOpsProblem.callRestaurant", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        ) : null}

        {problem.problemType === 'ACCEPT_OVERDUE' && (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.infoSoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
            onPress={() =>
              onTriggerAction({
                kind: 'NUDGE_ACCEPT',
                targetId: problem.orderId,
                titleEn: 'Send "Please accept" push + SMS',
                titleSw: 'Tuma ujumbe wa haraka (Push + SMS)',
                subtitle: `${problem.restaurantName} • #${problem.orderNumber}`,
              })
            }
          >
            <Ionicons name="notifications-outline" size={13} color={colors.info} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.info }}>
              {translate("admin.liveOpsProblem.pleaseAccept", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        )}

        {problem.branchId ? (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.warningSoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
            onPress={() =>
              onTriggerAction({
                kind: 'PAUSE_BRANCH',
                targetId: problem.branchId!,
                titleEn: 'Pause Restaurant Branch (30 min)',
                titleSw: 'Simamisha Tawi (Dakika 30)',
                subtitle: `${problem.restaurantName} • ${problem.branchName}`,
              })
            }
          >
            <Ionicons name="pause-circle-outline" size={13} color={colors.warning} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.warning }}>
              {translate("admin.liveOpsProblem.pauseBranch", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        ) : null}

        {problem.problemType === 'ISSUE_OPEN' && problem.issueId ? (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.successSoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
            onPress={() =>
              onTriggerAction({
                kind: 'MARK_ISSUE_HANDLED',
                targetId: problem.issueId!,
                titleEn: 'Mark Issue as Handled',
                titleSw: 'Weka Tatizo Limetatuliwa',
                subtitle: `#${problem.orderNumber} • ${problem.issueType || 'Issue'}`,
              })
            }
          >
            <Ionicons name="checkmark-circle-outline" size={13} color={colors.success} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.success }}>
              {translate("admin.liveOpsProblem.markHandled", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        ) : null}

        {problem.orderStatus !== 'CANCELLED' && problem.orderStatus !== 'COMPLETED' && (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.dangerSoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radii.sm }}
            onPress={() =>
              onTriggerAction({
                kind: 'CANCEL_AND_REFUND',
                targetId: problem.orderId,
                titleEn: 'Cancel & Refund Order (ADMIN)',
                titleSw: 'Ghairi na Rejesha Pesa (ADMIN)',
                subtitle: `#${problem.orderNumber} • ${problem.restaurantName} • ${formatMoney(problem.totalTzs)}`,
              })
            }
          >
            <Ionicons name="close-circle-outline" size={13} color={colors.danger} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.danger }}>
              {translate("admin.liveOpsProblem.cancelRefund", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};
