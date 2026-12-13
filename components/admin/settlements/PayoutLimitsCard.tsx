import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import { PayoutsRepository } from '../../../repositories/payouts.repository';
import type { PayoutLimitsState } from './useSettlementsPayouts';
import { translate } from '../../../i18n/translate';

interface Props {
  limits: PayoutLimitsState | null;
  language: 'en' | 'sw';
  onUpdated: () => void;
}

export const PayoutLimitsCard: React.FC<Props> = ({ limits, language, onUpdated }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [open, setOpen] = useState(false);
  const [singleVal, setSingleVal] = useState('');
  const [dailyVal, setDailyVal] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!limits) return null;

  const openEditor = () => {
    setSingleVal(String(limits.maxSinglePayoutTzs));
    setDailyVal(String(limits.maxDailyPayoutTzs));
    setReason('');
    setErr(null);
    setOpen(true);
  };

  const handleSave = async () => {
    const s = parseInt(singleVal.replace(/[^0-9]/g, ''), 10);
    const d = parseInt(dailyVal.replace(/[^0-9]/g, ''), 10);
    if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(d) || d < s) {
      setErr(translate("admin.payoutLimits.dailyLimitMustBe", isSw ? 'sw' : 'en'));
      return;
    }
    if (reason.trim().length < 3) {
      setErr(translate("admin.payoutLimits.pleaseProvideAnAudit", isSw ? 'sw' : 'en'));
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      await PayoutsRepository.updatePayoutLimits({
        maxSinglePayoutTzs: s,
        maxDailyPayoutTzs: d,
        reason: reason.trim(),
      });
      setOpen(false);
      onUpdated();
    } catch (e: any) {
      setErr(e?.message || 'Failed to update payout limits.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate("admin.payoutLimits.payoutLimitsFourEyes", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {translate("admin.payoutLimits.singleMaxDailyMax", isSw ? 'sw' : 'en', { v0: formatTzs(limits.maxSinglePayoutTzs), v1: formatTzs(limits.maxDailyPayoutTzs), v2: formatTzs(limits.todayReleasedTzs) })}
          </Text>
        </View>
        <TouchableOpacity style={[styles.editBtn, { borderColor: colors.border }]} onPress={openEditor}>
          <Ionicons name="options-outline" size={15} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: Typography.caption.fontSize }}>
            {translate("admin.payoutLimits.editLimits", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {translate("admin.payoutLimits.updatePayoutLimitsAal2", isSw ? 'sw' : 'en')}
            </Text>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate("admin.payoutLimits.maxSinglePayoutTzs", isSw ? 'sw' : 'en')}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={singleVal}
              onChangeText={setSingleVal}
              keyboardType="numeric"
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate("admin.payoutLimits.maxTotalPerDay", isSw ? 'sw' : 'en')}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={dailyVal}
              onChangeText={setDailyVal}
              keyboardType="numeric"
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate("admin.payoutLimits.auditReason", isSw ? 'sw' : 'en')}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={reason}
              onChangeText={setReason}
              placeholder={translate("admin.payoutLimits.eGSeasonalPayout", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
            />
            {err ? <Text style={styles.err}>{err}</Text> : null}
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={() => setOpen(false)}>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.primary, borderWidth: 0 }]}
                disabled={saving}
                onPress={handleSave}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Text style={{ color: colors.white, fontWeight: '800' }}>{translate("admin.payoutLimits.saveLimits", isSw ? 'sw' : 'en')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  title: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  sub: { fontSize: Typography.caption.fontSize, marginTop: 2, lineHeight: 17 },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 8, maxWidth: 440, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: Typography.body.fontSize, fontWeight: '800', marginBottom: 4 },
  label: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  err: { color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  btn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
});
