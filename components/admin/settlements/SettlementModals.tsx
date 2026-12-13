import { formatDateTime } from '../../../utils/format';
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import type { MerchantSettlement, MerchantSettlementItem, MerchantPayout, MerchantPayoutDestination } from '../../../types/domain';
import { translate } from '../../../i18n/translate';

interface Props {
  language: 'en' | 'sw';
  busy: boolean;
  detailData: { settlement: MerchantSettlement; items: MerchantSettlementItem[] } | null;
  holdTarget: MerchantSettlement | null;
  releaseTarget: { settlement: MerchantSettlement; destinations: MerchantPayoutDestination[] } | null;
  retryTarget: MerchantPayout | null;
  onCloseDetail: () => void;
  onCloseHold: () => void;
  onCloseRelease: () => void;
  onCloseRetry: () => void;
  onSubmitHold: (s: MerchantSettlement, reason: string) => void;
  onSubmitRelease: (settlementId: string, destinationId: string) => void;
  onSubmitRetry: (p: MerchantPayout, reason: string) => void;
}

export const SettlementModals: React.FC<Props> = ({
  language,
  busy,
  detailData,
  holdTarget,
  releaseTarget,
  retryTarget,
  onCloseDetail,
  onCloseHold,
  onCloseRelease,
  onCloseRetry,
  onSubmitHold,
  onSubmitRelease,
  onSubmitRetry,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [reason, setReason] = useState('');
  const [selectedDestId, setSelectedDestId] = useState<string>('');

  useEffect(() => {
    setReason('');
    if (releaseTarget) {
      const def = releaseTarget.destinations.find((d) => d.verificationStatus === 'VERIFIED' && d.isDefault)
        || releaseTarget.destinations.find((d) => d.verificationStatus === 'VERIFIED');
      setSelectedDestId(def?.id || '');
    }
  }, [holdTarget, releaseTarget, retryTarget]);

  const nowMs = Date.now();

  return (
    <>
      {/* Settlement Line-Item Detail Modal */}
      <Modal visible={Boolean(detailData)} transparent animationType="fade" onRequestClose={onCloseDetail}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{detailData?.settlement.reference}</Text>
              <TouchableOpacity onPress={onCloseDetail}><Ionicons name="close" size={22} color={colors.textSecondary} /></TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {(detailData?.items || []).map((it) => (
                <View key={it.id} style={[styles.itemRow, { borderColor: colors.border }]}>
                  <Text style={{ color: colors.textPrimary, fontSize: 12, fontWeight: '700' }}>
                    {it.entryType} · {it.orderId || it.paymentId || it.ledgerEntryId.slice(0, 8)}
                  </Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{formatTzs(Number(it.netTzs || it.grossTzs || 0))}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Hold / Unhold Reason Modal */}
      <Modal visible={Boolean(holdTarget)} transparent animationType="fade" onRequestClose={onCloseHold}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {holdTarget?.status === 'ON_HOLD' ? (translate("admin.settlementModals.releaseHold", isSw ? 'sw' : 'en')) : (translate("admin.settlementModals.placeSettlementOnHold", isSw ? 'sw' : 'en'))}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={translate("admin.settlementModals.auditReasonMin5", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
              value={reason}
              onChangeText={setReason}
              multiline
            />
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={onCloseHold}>
                <Text style={{ color: colors.textPrimary }}>{translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#DC2626', borderWidth: 0, opacity: reason.trim().length >= 5 && !busy ? 1 : 0.45 }]}
                disabled={reason.trim().length < 5 || busy}
                onPress={() => holdTarget && onSubmitHold(holdTarget, reason.trim())}
              >
                {busy ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.btnLight}>{translate("admin.liveOpsAction.confirm", isSw ? 'sw' : 'en')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Single Release Destination Picker Modal */}
      <Modal visible={Boolean(releaseTarget)} transparent animationType="fade" onRequestClose={onCloseRelease}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("admin.settlementModals.selectVerifiedDestinationTo", isSw ? 'sw' : 'en')}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              {releaseTarget?.settlement.reference} · {formatTzs(Number(releaseTarget?.settlement.netPayableTzs || 0))}
            </Text>
            <ScrollView style={{ maxHeight: 240 }}>
              {(releaseTarget?.destinations || []).map((d) => {
                const eligibleMs = d.eligibleForPayoutAt ? new Date(d.eligibleForPayoutAt).getTime() : 0;
                const cooling = eligibleMs > nowMs;
                const selectable = d.verificationStatus === 'VERIFIED' && !cooling;
                const active = selectedDestId === d.id;
                return (
                  <TouchableOpacity
                    key={d.id}
                    disabled={!selectable}
                    onPress={() => setSelectedDestId(d.id)}
                    style={[
                      styles.destRow,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        opacity: selectable ? 1 : 0.55,
                      },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontWeight: '800', fontSize: 13 }}>
                      {d.provider} · {d.maskedAccountIdentifier} ({d.accountName})
                    </Text>
                    <Text style={{ color: cooling ? '#DC2626' : colors.textSecondary, fontSize: 11 }}>
                      {d.verificationStatus}
                      {cooling ? ` · ${translate("admin.settlementModals.24hCoolingUntil", isSw ? 'sw' : 'en')} ${formatDateTime(eligibleMs, 'en')}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={onCloseRelease}>
                <Text style={{ color: colors.textPrimary }}>{translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#16A34A', borderWidth: 0, opacity: selectedDestId && !busy ? 1 : 0.45 }]}
                disabled={!selectedDestId || busy}
                onPress={() => releaseTarget && onSubmitRelease(releaseTarget.settlement.id, selectedDestId)}
              >
                {busy ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.btnLight}>{translate("admin.settlementModals.releasePayout", isSw ? 'sw' : 'en')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Failed Payout Retry Modal */}
      <Modal visible={Boolean(retryTarget)} transparent animationType="fade" onRequestClose={onCloseRetry}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("admin.settlementModals.retryFailedPayout", isSw ? 'sw' : 'en')}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={translate("admin.settlementModals.retryReasonMin5", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
              value={reason}
              onChangeText={setReason}
              multiline
            />
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={onCloseRetry}>
                <Text style={{ color: colors.textPrimary }}>{translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#EA580C', borderWidth: 0, opacity: reason.trim().length >= 5 && !busy ? 1 : 0.45 }]}
                disabled={reason.trim().length < 5 || busy}
                onPress={() => retryTarget && onSubmitRetry(retryTarget, reason.trim())}
              >
                {busy ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.btnLight}>{translate("admin.settlementModals.retry", isSw ? 'sw' : 'en')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 10, maxWidth: 480, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '800' },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, paddingVertical: 8 },
  destRow: { borderWidth: 1.5, borderRadius: 10, padding: 10, marginBottom: 8, gap: 3 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 72, textAlignVertical: 'top', fontSize: 13 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  btn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  btnLight: { color: '#FFF', fontWeight: '800' },
});
