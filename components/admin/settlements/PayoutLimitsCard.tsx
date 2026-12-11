import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import { PayoutsRepository } from '../../../repositories/payouts.repository';
import type { PayoutLimitsState } from './useSettlementsPayouts';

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
      setErr(isSw ? 'Kikomo cha siku lazima kiwe >= kikomo cha malipo moja.' : 'Daily limit must be >= single payout limit.');
      return;
    }
    if (reason.trim().length < 3) {
      setErr(isSw ? 'Andika sababu ya kubadilisha vikomo.' : 'Please provide an audit reason.');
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
            {isSw ? 'Vikomo vya Malipo & Udhibiti wa Watu Wawili' : 'Payout Limits & Four-Eyes Control'}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {isSw
              ? `Malipo moja: ${formatTzs(limits.maxSinglePayoutTzs)} · Siku: ${formatTzs(limits.maxDailyPayoutTzs)} · Leo imetumika: ${formatTzs(limits.todayReleasedTzs)} (Zaidi ya kikomo: SUPER_ADMIN)`
              : `Single max: ${formatTzs(limits.maxSinglePayoutTzs)} · Daily max: ${formatTzs(limits.maxDailyPayoutTzs)} · Released today: ${formatTzs(limits.todayReleasedTzs)} (Above limit requires SUPER_ADMIN)`}
          </Text>
        </View>
        <TouchableOpacity style={[styles.editBtn, { borderColor: colors.border }]} onPress={openEditor}>
          <Ionicons name="options-outline" size={15} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 12 }}>
            {isSw ? 'Badili Vikomo' : 'Edit Limits'}
          </Text>
        </TouchableOpacity>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {isSw ? 'Badilisha Vikomo vya Malipo (AAL2)' : 'Update Payout Limits (AAL2)'}
            </Text>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {isSw ? 'Kikomo cha malipo moja (TZS)' : 'Max single payout (TZS)'}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={singleVal}
              onChangeText={setSingleVal}
              keyboardType="numeric"
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {isSw ? 'Kikomo cha jumla kwa siku (TZS)' : 'Max total per day (TZS)'}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={dailyVal}
              onChangeText={setDailyVal}
              keyboardType="numeric"
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {isSw ? 'Sababu ya ukaguzi' : 'Audit reason'}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={reason}
              onChangeText={setReason}
              placeholder={isSw ? 'Mfano: Ongezeko la mauzo ya msimu' : 'e.g. Seasonal payout volume adjustment'}
              placeholderTextColor={colors.textMuted}
            />
            {err ? <Text style={styles.err}>{err}</Text> : null}
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={() => setOpen(false)}>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{isSw ? 'Ghairi' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.primary, borderWidth: 0 }]}
                disabled={saving}
                onPress={handleSave}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={{ color: '#FFF', fontWeight: '800' }}>{isSw ? 'Hifadhi' : 'Save Limits'}</Text>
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
  title: { fontSize: 13, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 8, maxWidth: 440, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
  label: { fontSize: 12, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  err: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  btn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
});
