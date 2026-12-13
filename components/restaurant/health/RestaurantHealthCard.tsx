import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import { formatDateOnly } from '../../../utils/format';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantHealthRepository } from '../../../repositories/restaurantHealth.repository';
import type { RestaurantHealthReport } from '../../../types/restaurantHealth';
import type { PortalRatingSummary, PortalVerificationSummary } from '../../../types/domain';
import type { ThemeColors } from '../../../theme/palettes';
import { translate } from '../../../i18n/translate';
import { formatCanonicalRating } from '../../../utils/ratingFormat';

interface Props {
  restaurantId: string;
  ratingSummary?: PortalRatingSummary | null;
  verificationSummary?: PortalVerificationSummary | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
}

const LEVEL_COLOR: Record<string, { bg: string; fg: string; en: string; sw: string }> = {
  GOOD: { bg: Colors.successLight, fg: Colors.success, en: 'Good', sw: 'Nzuri' },
  WATCH: { bg: Colors.warningLight, fg: Colors.textMuted, en: 'Watch', sw: 'Angalizo' },
  AT_RISK: { bg: Colors.primaryMuted, fg: Colors.primary, en: 'At Risk', sw: 'Hatarini' },
  REVIEW: { bg: Colors.errorLight, fg: Colors.error, en: 'Admin Review', sw: 'Ukaguzi wa MloHub' },
  INSUFFICIENT_DATA: { bg: Colors.borderLight, fg: Colors.textSecondary, en: 'Not enough orders yet', sw: 'Bado oda hazijatosha' },
};

export const RestaurantHealthCard: React.FC<Props> = ({
  restaurantId,
  ratingSummary = null,
  verificationSummary = null,
  language,
  colors,
}) => {
  const isSw = language === 'sw';
  const [report, setReport] = useState<RestaurantHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [savingReply, setSavingReply] = useState(false);
  const [replyMsg, setReplyMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    try {
      const data = await RestaurantHealthRepository.getRestaurantHealth(restaurantId, 28);
      setReport(data);
      setReplyText(data.ownerReplyNote || '');
    } catch {
      // Non-blocking card
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleReply = async () => {
    if (replyText.trim().length < 5) return;
    setSavingReply(true);
    setReplyMsg(null);
    try {
      await RestaurantHealthRepository.replyToHealthReview(restaurantId, replyText.trim());
      setReplyMsg(translate("restaurant.restaurantHealth.yourNoteHasBeen", isSw ? 'sw' : 'en'));
      await load();
    } catch (e: any) {
      setReplyMsg(e?.message || 'Failed to save reply.');
    } finally {
      setSavingReply(false);
    }
  };

  if (loading && !report) {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }
  if (!report) return null;

  const badge = LEVEL_COLOR[report.level] || LEVEL_COLOR.INSUFFICIENT_DATA;
  const watchTip =
    report.topCause === 'SOLD_OUT'
      ? translate("restaurant.restaurantHealth.mostOfYourCancellations", isSw ? 'sw' : 'en')
      : report.topCause === 'MISSED_ACCEPT'
      ? translate("restaurant.restaurantHealth.severalOrdersTimedOut", isSw ? 'sw' : 'en')
      : translate("restaurant.restaurantHealth.doubleCheckPackedItems", isSw ? 'sw' : 'en');

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: report.level === 'AT_RISK' || report.level === 'REVIEW' ? colors.error : colors.border }]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate("restaurant.restaurantHealth.restaurantHealth28Days", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {report.enoughOrders
              ? translate("restaurant.restaurantHealth.paidOrdersPublicHolidays", isSw ? 'sw' : 'en', { v0: report.paidOrdersCount, v1: report.healthScore ?? '—' })
              : translate("restaurant.restaurantHealth.ordersNoActionUntil", isSw ? 'sw' : 'en', { v0: report.paidOrdersCount, v1: report.minOrdersRequired })}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <Text style={[styles.badgeText, { color: badge.fg }]}>{isSw ? badge.sw : badge.en}</Text>
        </View>
      </View>

      {report.level === 'WATCH' ? (
        <View style={styles.tipBox}>
          <Ionicons name="bulb-outline" size={16} color={colors.textMuted} />
          <Text style={styles.tipText}>{watchTip}</Text>
        </View>
      ) : null}

      {report.level === 'AT_RISK' || report.level === 'REVIEW' ? (
        <View style={styles.redBanner}>
          <Text style={styles.redTitle}>
            {report.boostSuppressed
              ? translate("restaurant.restaurantHealth.discoveryBoostPausedCustomers", isSw ? 'sw' : 'en')
              : translate("restaurant.restaurantHealth.warningIssueRateIs", isSw ? 'sw' : 'en', { v0: report.operationsIssueRatePct })}
          </Text>
          {report.worstOrders.length > 0 ? (
            <View style={{ gap: 2 }}>
              <Text style={styles.redSub}>{translate("restaurant.restaurantHealth.3WorstOrders", isSw ? 'sw' : 'en')}</Text>
              {report.worstOrders.map((o) => (
                <Text key={o.orderId} style={styles.redItem}>
                  • {o.orderNumber} ({o.issueKind}) — {o.reason}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.grid}>
        {[
          {
            label: translate("restaurant.restaurantHealth.avoidableCancels", isSw ? 'sw' : 'en'),
            val: `${report.avoidableCancelRatePct}%`,
            fix: translate("restaurant.restaurantHealth.useSoldOutToday", isSw ? 'sw' : 'en'),
          },
          {
            label: translate("restaurant.restaurantHealth.wrongMissingItems", isSw ? 'sw' : 'en'),
            val: `${report.wrongMissingRatePct}%`,
            fix: translate("restaurant.restaurantHealth.verifyTicketBeforeSealing", isSw ? 'sw' : 'en'),
          },
          {
            label: translate("restaurant.restaurantHealth.lateReady1stPromise", isSw ? 'sw' : 'en'),
            val: `${report.lateReadyRatePct}%`,
            fix: translate("restaurant.restaurantHealth.pickHonestPrepTime", isSw ? 'sw' : 'en'),
          },
          {
            label: translate("restaurant.restaurantHealth.downtimeTarget1", isSw ? 'sw' : 'en'),
            val: `${report.downtimeRatePct}%`,
            fix: translate("restaurant.restaurantHealth.keepAccurateHoursStart", isSw ? 'sw' : 'en'),
          },
          {
            label: translate("restaurant.restaurantHealth.customerRating", isSw ? 'sw' : 'en'),
            val: formatCanonicalRating(
              ratingSummary ?? { average: report.avgRating ?? null, count: report.publishedReviewsCount ?? 0 },
              language
            ),
            fix: translate("restaurant.restaurantHealth.hotFoodCarefulPackaging", isSw ? 'sw' : 'en'),
          },
          {
            label: translate("restaurant.restaurantHealth.verifiedKitchen20", isSw ? 'sw' : 'en'),
            val: (verificationSummary ? verificationSummary.isVerified : report.kitchenVerified)
              ? translate('portal.verification.verifiedYes', language)
              : translate('portal.verification.verifiedPending', language),
            fix: verificationSummary?.kitchenVideoStatus === 'NONE'
              ? translate('portal.verification.optionalVideo', language)
              : translate("restaurant.restaurantHealth.hotFoodCarefulPackaging", isSw ? 'sw' : 'en'),
          },
        ].map((m) => (
          <View key={m.label} style={[styles.metricBox, { borderColor: colors.border }]}>
            <Text style={[styles.mLabel, { color: colors.textSecondary }]}>{m.label}</Text>
            <Text style={[styles.mVal, { color: colors.textPrimary }]}>{m.val}</Text>
            <Text style={[styles.mFix, { color: colors.textMuted }]}>{m.fix}</Text>
          </View>
        ))}
      </View>

      {report.level === 'REVIEW' || report.level === 'AT_RISK' ? (
        <View style={{ gap: 6, marginTop: 4 }}>
          <Text style={[styles.mLabel, { color: colors.textPrimary }]}>
            {translate("restaurant.restaurantHealth.replyToMlohubReview", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            value={replyText}
            onChangeText={setReplyText}
            placeholder={translate("restaurant.restaurantHealth.explainWhatHappenedAnd", isSw ? 'sw' : 'en')}
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <TouchableOpacity
            style={[styles.replyBtn, { backgroundColor: colors.primary, opacity: replyText.trim().length >= 5 && !savingReply ? 1 : 0.45 }]}
            disabled={replyText.trim().length < 5 || savingReply}
            onPress={handleReply}
          >
            <Text style={{ color: colors.white, fontWeight: '800', fontSize: Typography.caption.fontSize }}>
              {translate("restaurant.restaurantHealth.sendReplyNote", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
          {replyMsg ? <Text style={{ color: colors.success, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{replyMsg}</Text> : null}
        </View>
      ) : null}

      {report.events.length > 0 ? (
        <View style={styles.timeline}>
          <Text style={[styles.mLabel, { color: colors.textSecondary }]}>
            {translate("restaurant.restaurantHealth.warningsActionsHistory", isSw ? 'sw' : 'en')}
          </Text>
          {report.events.slice(0, 4).map((e) => (
            <Text key={e.id} style={[styles.eventLine, { color: colors.textSecondary }]}>
              • {formatDateOnly(e.createdAt, 'en')} — {isSw ? e.messageSw : e.messageEn}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1.5, borderRadius: 14, padding: 14, marginBottom: 14, gap: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  sub: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  tipBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.warningLight, borderRadius: 10, padding: 10 },
  tipText: { color: Colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700', flex: 1 },
  redBanner: { backgroundColor: Colors.errorLight, borderColor: Colors.border, borderWidth: 1, borderRadius: 10, padding: 10, gap: 6 },
  redTitle: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800' },
  redSub: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  redItem: { color: Colors.textPrimary, fontSize: Typography.caption.fontSize },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricBox: { flexBasis: '48%', flexGrow: 1, borderWidth: 1, borderRadius: 10, padding: 8, gap: 2 },
  mLabel: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  mVal: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  mFix: { fontSize: Typography.caption.fontSize },
  input: { borderWidth: 1, borderRadius: 8, padding: 8, minHeight: 56, fontSize: Typography.caption.fontSize, textAlignVertical: 'top' },
  replyBtn: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  timeline: { gap: 3, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: 8 },
  eventLine: { fontSize: Typography.caption.fontSize },
});
