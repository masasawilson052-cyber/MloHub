import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../../types/domain';
import { formatAlertDurationMmSs } from '../../../hooks/useNewOrderAlert';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';
import { formatNumber } from '../../../utils/format';

export interface NewOrderAlertBannerProps {
  unacknowledgedCount: number;
  oldestOrder: Order | null;
  nowMs: number;
  isMuted: boolean;
  muteRemainingSeconds: number;
  language: 'en' | 'sw';
  onOpenOrder: (order: Order) => void;
  onMuteTwoMinutes: () => void;
}

export function buildBannerHeadline(params: {
  count: number;
  oldestOrder: Order;
  nowMs: number;
  language: 'en' | 'sw';
}): string {
  const { count, oldestOrder, nowMs, language } = params;
  const orderAny = oldestOrder as any;
  const deadlineRaw: string | undefined =
    orderAny.acceptByAt || orderAny.acceptanceDeadlineAt || orderAny.accept_by_at;

  if (deadlineRaw) {
    const remainingSec = Math.max(0, Math.floor((new Date(deadlineRaw).getTime() - nowMs) / 1000));
    const timer = formatAlertDurationMmSs(remainingSec);
    if (language === 'sw') {
      return count === 1
        ? `Agizo 1 jipya, kubali ndani ya ${timer}`
        : `Maagizo ${count} mapya, kubali ndani ya ${timer}`;
    }
    return count === 1
      ? `1 new order, accept within ${timer}`
      : `${count} new orders, accept within ${timer}`;
  }

  const createdMs = new Date(oldestOrder.createdAt).getTime();
  const elapsedSec = Number.isFinite(createdMs) ? Math.max(0, Math.floor((nowMs - createdMs) / 1000)) : 0;
  const elapsed = formatAlertDurationMmSs(elapsedSec);
  if (language === 'sw') {
    return count === 1
      ? `Agizo 1 jipya • limefika ${elapsed} iliyopita`
      : `Maagizo ${count} mapya • la kwanza ${elapsed} iliyopita`;
  }
  return count === 1
    ? `1 new order • waiting ${elapsed}`
    : `${count} new orders • oldest waiting ${elapsed}`;
}

export const NewOrderAlertBanner: React.FC<NewOrderAlertBannerProps> = ({
  unacknowledgedCount,
  oldestOrder,
  nowMs,
  isMuted,
  muteRemainingSeconds,
  language,
  onOpenOrder,
  onMuteTwoMinutes,
}) => {
  if (unacknowledgedCount === 0 || !oldestOrder) return null;

  const isSw = language === 'sw';
  const headline = buildBannerHeadline({
    count: unacknowledgedCount,
    oldestOrder,
    nowMs,
    language,
  });

  const muteLabel = isMuted
    ? translate("restaurant.newOrderAlertBanner.muted", isSw ? 'sw' : 'en', { v0: formatAlertDurationMmSs(muteRemainingSeconds) })
    : translate("restaurant.newOrderAlertBanner.mute2Minutes", isSw ? 'sw' : 'en');

  return (
    <View style={styles.banner} accessibilityRole="alert" testID="new-order-alert-banner">
      <View style={styles.leftBlock}>
        <View style={styles.pulseDot}>
          <Ionicons name="notifications" size={18} color={Colors.error} />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.headline} numberOfLines={2}>
            {headline}
          </Text>
          <Text style={styles.subline} numberOfLines={1}>
            {translate("restaurant.newOrderAlertBanner.tzs", isSw ? 'sw' : 'en', { v0: oldestOrder.orderNumber, v1: formatNumber(oldestOrder.totalTzs) })}
          </Text>
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.openBtn}
          onPress={() => onOpenOrder(oldestOrder)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={translate("restaurant.newOrderAlertBanner.openOrder", isSw ? 'sw' : 'en')}
          testID="open-new-order-button"
        >
          <Text style={styles.openBtnText}>{translate("restaurant.newOrderAlertBanner.openOrder", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.muteBtn, isMuted && styles.muteBtnActive]}
          onPress={onMuteTwoMinutes}
          disabled={isMuted}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={muteLabel}
          testID="mute-2m-button"
        >
          <Ionicons
            name={isMuted ? 'volume-mute' : 'volume-off-outline'}
            size={15}
            color={Colors.white}
          />
          <Text style={styles.muteBtnText}>{muteLabel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    width: '100%',
    backgroundColor: Colors.primary,
    borderBottomWidth: 2,
    borderBottomColor: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  leftBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
    minWidth: 200,
  },
  pulseDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.warningLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
  },
  headline: {
    color: Colors.white,
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
  },
  subline: {
    color: Colors.primaryMuted,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    marginTop: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  openBtn: {
    backgroundColor: Colors.white,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radii.md,
  },
  openBtnText: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  muteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: Radii.md,
  },
  muteBtnActive: {
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
  },
  muteBtnText: {
    color: Colors.white,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
});
