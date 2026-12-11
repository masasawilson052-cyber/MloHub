import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantHealthRepository } from '../../../repositories/restaurantHealth.repository';
import type { RestaurantHealthReport } from '../../../types/restaurantHealth';
import type { ThemeColors } from '../../../theme/palettes';

interface Props {
  restaurantId: string;
  language: 'en' | 'sw';
  colors: ThemeColors;
}

const LEVEL_COLOR: Record<string, { bg: string; fg: string; en: string; sw: string }> = {
  GOOD: { bg: '#DCFCE7', fg: '#15803D', en: 'Good', sw: 'Nzuri' },
  WATCH: { bg: '#FEF9C3', fg: '#A16207', en: 'Watch', sw: 'Angalizo' },
  AT_RISK: { bg: '#FFEDD5', fg: '#C2410C', en: 'At Risk', sw: 'Hatarini' },
  REVIEW: { bg: '#FEE2E2', fg: '#B91C1C', en: 'Admin Review', sw: 'Ukaguzi wa MloHub' },
  INSUFFICIENT_DATA: { bg: '#F3F4F6', fg: '#4B5563', en: 'Not enough orders yet', sw: 'Bado oda hazijatosha' },
};

export const RestaurantHealthCard: React.FC<Props> = ({ restaurantId, language, colors }) => {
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
      setReplyMsg(isSw ? 'Maelezo yako yamehifadhiwa kwa timu ya MloHub.' : 'Your note has been sent to MloHub review team.');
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
      ? isSw
        ? 'Kufutwa kwako kwingi kunatokana na vyakula vilivyoisha — tumia "Vimeisha leo" kila asubuhi.'
        : 'Most of your cancellations are sold-out dishes — use "Sold out today" each morning.'
      : report.topCause === 'MISSED_ACCEPT'
      ? isSw
        ? 'Oda kadhaa zimekosa kukubaliwa kwa wakati — washa zamu (Start Shift) ili sauti ya tahadhari ilie.'
        : 'Several orders timed out before acceptance — keep Start Shift active so alerts ring.'
      : isSw
      ? 'Kagua vifurushi kabla ya kuwapa wateja au madereva ili kupunguza makosa ya oda.'
      : 'Double-check packed items before handoff to lower order issue rates.';

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: report.level === 'AT_RISK' || report.level === 'REVIEW' ? '#DC2626' : colors.border }]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {isSw ? 'Afya ya Mgahawa (Siku 28)' : 'Restaurant Health (28 Days)'}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {report.enoughOrders
              ? isSw
                ? `Oda ${report.paidOrdersCount} (sikukuu hazihesabiwi) · Alama ${report.healthScore ?? '—'}/100`
                : `${report.paidOrdersCount} paid orders (public holidays excluded) · Score ${report.healthScore ?? '—'}/100`
              : isSw
              ? `Oda ${report.paidOrdersCount}/${report.minOrdersRequired} — hakuna hatua hadi ufikishe oda ${report.minOrdersRequired}.`
              : `${report.paidOrdersCount}/${report.minOrdersRequired} orders — no action until ${report.minOrdersRequired} orders.`}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <Text style={[styles.badgeText, { color: badge.fg }]}>{isSw ? badge.sw : badge.en}</Text>
        </View>
      </View>

      {report.level === 'WATCH' ? (
        <View style={styles.tipBox}>
          <Ionicons name="bulb-outline" size={16} color="#A16207" />
          <Text style={styles.tipText}>{watchTip}</Text>
        </View>
      ) : null}

      {report.level === 'AT_RISK' || report.level === 'REVIEW' ? (
        <View style={styles.redBanner}>
          <Text style={styles.redTitle}>
            {report.boostSuppressed
              ? isSw
                ? 'Kipaumbele cha utafutaji kimesimamishwa (wateja bado wanaweza kukupata na kuagiza).'
                : 'Discovery boost paused (customers can still find and order from you).'
              : isSw
              ? `Onyo: Kiwango cha matatizo ni ${report.operationsIssueRatePct}%. Rekebisha ndani ya siku 7 ili usipoteze kipaumbele.`
              : `Warning: Issue rate is ${report.operationsIssueRatePct}%. Improve within 7 days to keep discovery boost.`}
          </Text>
          {report.worstOrders.length > 0 ? (
            <View style={{ gap: 2 }}>
              <Text style={styles.redSub}>{isSw ? 'Oda 3 zilizoathiri zaidi:' : '3 worst orders:'}</Text>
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
            label: isSw ? 'Kufutwa kunakoweza kuepukika' : 'Avoidable cancels',
            val: `${report.avoidableCancelRatePct}%`,
            fix: isSw ? 'Tumia Vimeisha leo & kubali oda haraka' : 'Use Sold out today & accept fast',
          },
          {
            label: isSw ? 'Vyakula vibaya / vilivyokosekana' : 'Wrong / missing items',
            val: `${report.wrongMissingRatePct}%`,
            fix: isSw ? 'Hakiki tiketi kabla ya kufunga' : 'Verify ticket before sealing bag',
          },
          {
            label: isSw ? 'Kuchelewa kuwa tayari' : 'Late ready (1st promise)',
            val: `${report.lateReadyRatePct}%`,
            fix: isSw ? 'Chagua dakika halisi za kupika / Busy' : 'Pick honest prep time or Busy mode',
          },
          {
            label: isSw ? 'Muda wa kuzima (Downtime)' : 'Downtime (target ≤ 1%)',
            val: `${report.downtimeRatePct}%`,
            fix: isSw ? 'Weka saa sahihi & washa Start Shift' : 'Keep accurate hours & Start Shift on',
          },
          {
            label: isSw ? 'Tathmini ya wateja' : 'Customer rating',
            val: report.avgRating ? `${report.avgRating} ★ (${report.publishedReviewsCount})` : '—',
            fix: isSw ? 'Chakula cha moto & ufungashaji bora' : 'Hot food & careful packaging',
          },
          {
            label: isSw ? 'Jiko Lililothibitishwa (20%)' : 'Verified kitchen (20%)',
            val: report.kitchenVerified ? (isSw ? 'Ndiyo' : 'Yes') : (isSw ? 'Hapana' : 'No'),
            fix: isSw ? 'Pakia video ya jiko kupata alama' : 'Upload kitchen walk-through video',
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
            {isSw ? 'Jibu kwa timu ya MloHub (maelezo yako):' : 'Reply to MloHub review team:'}
          </Text>
          <TextInput
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            value={replyText}
            onChangeText={setReplyText}
            placeholder={isSw ? 'Eleza kilichotokea na hatua unazochukua...' : 'Explain what happened and steps you are taking...'}
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <TouchableOpacity
            style={[styles.replyBtn, { backgroundColor: colors.primary, opacity: replyText.trim().length >= 5 && !savingReply ? 1 : 0.45 }]}
            disabled={replyText.trim().length < 5 || savingReply}
            onPress={handleReply}
          >
            <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 12 }}>
              {isSw ? 'Tuma Maelezo' : 'Send Reply Note'}
            </Text>
          </TouchableOpacity>
          {replyMsg ? <Text style={{ color: '#15803D', fontSize: 12, fontWeight: '700' }}>{replyMsg}</Text> : null}
        </View>
      ) : null}

      {report.events.length > 0 ? (
        <View style={styles.timeline}>
          <Text style={[styles.mLabel, { color: colors.textSecondary }]}>
            {isSw ? 'Historia ya Maonyo na Hatua:' : 'Warnings & Actions History:'}
          </Text>
          {report.events.slice(0, 4).map((e) => (
            <Text key={e.id} style={[styles.eventLine, { color: colors.textSecondary }]}>
              • {new Date(e.createdAt).toLocaleDateString()} — {isSw ? e.messageSw : e.messageEn}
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
  title: { fontSize: 16, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  tipBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF9C3', borderRadius: 10, padding: 10 },
  tipText: { color: '#854D0E', fontSize: 12, fontWeight: '700', flex: 1 },
  redBanner: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 10, padding: 10, gap: 6 },
  redTitle: { color: '#991B1B', fontSize: 12, fontWeight: '800' },
  redSub: { color: '#991B1B', fontSize: 11, fontWeight: '700' },
  redItem: { color: '#7F1D1D', fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricBox: { flexBasis: '48%', flexGrow: 1, borderWidth: 1, borderRadius: 10, padding: 8, gap: 2 },
  mLabel: { fontSize: 11, fontWeight: '700' },
  mVal: { fontSize: 15, fontWeight: '900' },
  mFix: { fontSize: 10 },
  input: { borderWidth: 1, borderRadius: 8, padding: 8, minHeight: 56, fontSize: 12, textAlignVertical: 'top' },
  replyBtn: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  timeline: { gap: 3, borderTopWidth: 1, borderTopColor: '#E5E7EB', paddingTop: 8 },
  eventLine: { fontSize: 11 },
});
