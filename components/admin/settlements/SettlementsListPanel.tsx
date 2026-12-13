import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import { formatDateOnly } from '../../../utils/format';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import type { MerchantSettlement } from '../../../types/domain';
import type { PayoutLimitsState } from './useSettlementsPayouts';
import { translate } from '../../../i18n/translate';

interface Props {
  settlements: MerchantSettlement[];
  selectedIds: string[];
  currentUserId?: string;
  limits: PayoutLimitsState | null;
  busy: boolean;
  language: 'en' | 'sw';
  onToggleSelect: (id: string) => void;
  onBulkApprove: (ids: string[]) => void;
  onBulkRelease: (ids: string[]) => void;
  onApproveSingle: (s: MerchantSettlement) => void;
  onOpenRelease: (s: MerchantSettlement) => void;
  onOpenHold: (s: MerchantSettlement) => void;
  onInspect: (s: MerchantSettlement) => void;
}

const APPROVABLE = new Set(['PENDING_APPROVAL', 'CALCULATED', 'UNDER_REVIEW']);

export const SettlementsListPanel: React.FC<Props> = ({
  settlements,
  selectedIds,
  currentUserId,
  limits,
  busy,
  language,
  onToggleSelect,
  onBulkApprove,
  onBulkRelease,
  onApproveSingle,
  onOpenRelease,
  onOpenHold,
  onInspect,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';

  const selectedApproveIds = settlements
    .filter((s) => selectedIds.includes(s.id) && APPROVABLE.has(s.status))
    .map((s) => s.id);
  const selectedReleaseIds = settlements
    .filter((s) => selectedIds.includes(s.id) && s.status === 'APPROVED' && s.approvedBy && s.approvedBy !== currentUserId)
    .map((s) => s.id);
  const selectedTotalTzs = settlements
    .filter((s) => selectedIds.includes(s.id))
    .reduce((acc, s) => acc + Number(s.netPayableTzs || 0), 0);

  return (
    <View style={styles.wrap}>
      {selectedIds.length > 0 ? (
        <View style={[styles.bulkBar, { backgroundColor: colors.card, borderColor: colors.primary }]}>
          <Text style={[styles.bulkText, { color: colors.textPrimary }]}>
            {translate("admin.settlementsList.selectedTotal", isSw ? 'sw' : 'en', { v0: selectedIds.length, v1: formatTzs(selectedTotalTzs) })}
          </Text>
          <View style={styles.btnRow}>
            {selectedApproveIds.length > 0 ? (
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.info }]}
                disabled={busy}
                onPress={() => onBulkApprove(selectedApproveIds)}
              >
                <Text style={styles.btnText}>
                  {translate("admin.settlementsList.bulkApprove", isSw ? 'sw' : 'en', { v0: selectedApproveIds.length })}
                </Text>
              </TouchableOpacity>
            ) : null}
            {selectedReleaseIds.length > 0 ? (
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.success }]}
                disabled={busy}
                onPress={() => onBulkRelease(selectedReleaseIds)}
              >
                <Text style={styles.btnText}>
                  {translate("admin.settlementsList.bulkRelease", isSw ? 'sw' : 'en', { v0: selectedReleaseIds.length })}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      {settlements.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
            {translate("admin.settlementsList.noSettlementsMatchThe", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        settlements.map((s) => {
          const amount = Number(s.netPayableTzs || 0);
          const isApprovable = APPROVABLE.has(s.status);
          const isApproved = s.status === 'APPROVED';
          const sameAdminAsMaker = Boolean(currentUserId && s.approvedBy && s.approvedBy === currentUserId);
          const aboveSingleLimit = Boolean(limits && amount > limits.maxSinglePayoutTzs);
          const checked = selectedIds.includes(s.id);

          return (
            <View key={s.id} style={[styles.card, { backgroundColor: colors.card, borderColor: checked ? colors.primary : colors.border }]}>
              <View style={styles.rowBetween}>
                <TouchableOpacity style={styles.checkWrap} onPress={() => onToggleSelect(s.id)}>
                  <Ionicons
                    name={checked ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={checked ? colors.primary : colors.textMuted}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.ref, { color: colors.textPrimary }]}>{s.reference}</Text>
                    <Text style={[styles.meta, { color: colors.textSecondary }]}>
                      {s.restaurantId} · {s.settlementDate || formatDateOnly(s.periodStart, 'en')}
                      {s.expectedPayoutDate ? ` · ${translate("admin.settlementsList.expected", isSw ? 'sw' : 'en')}: ${s.expectedPayoutDate}` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>

                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[styles.amount, { color: colors.textPrimary }]}>{formatTzs(amount)}</Text>
                  <Text style={s.status === 'PAID' ? styles.badgeGreen : s.status === 'ON_HOLD' ? styles.badgeRed : styles.badgeAmber}>
                    {s.status}
                  </Text>
                </View>
              </View>

              {aboveSingleLimit ? (
                <Text style={styles.warn}>
                  {translate("admin.settlementsList.aboveSinglePayoutLimit", isSw ? 'sw' : 'en')}
                </Text>
              ) : null}

              {isApproved && sameAdminAsMaker ? (
                <Text style={styles.warn}>
                  {translate("admin.settlementsList.youApprovedThisSettlement", isSw ? 'sw' : 'en')}
                </Text>
              ) : null}

              <View style={styles.btnRow}>
                <TouchableOpacity style={[styles.ghostBtn, { borderColor: colors.border }]} onPress={() => onInspect(s)}>
                  <Text style={{ color: colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{translate("admin.settlementsList.details", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>

                {isApprovable ? (
                  <TouchableOpacity
                    style={[styles.btn, { backgroundColor: colors.info }]}
                    disabled={busy}
                    onPress={() => onApproveSingle(s)}
                  >
                    <Text style={styles.btnText}>{translate("admin.settlementsList.approveMaker", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}

                {isApproved ? (
                  <TouchableOpacity
                    style={[styles.btn, { backgroundColor: colors.success, opacity: sameAdminAsMaker ? 0.45 : 1 }]}
                    disabled={busy || sameAdminAsMaker}
                    onPress={() => onOpenRelease(s)}
                  >
                    <Text style={styles.btnText}>{translate("admin.settlementsList.releasePayoutChecker", isSw ? 'sw' : 'en')}</Text>
                  </TouchableOpacity>
                ) : null}

                {s.status !== 'PAID' && s.status !== 'CANCELLED' ? (
                  <TouchableOpacity style={[styles.ghostBtn, { borderColor: colors.error }]} onPress={() => onOpenHold(s)}>
                    <Text style={{ color: colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>
                      {s.status === 'ON_HOLD' ? (translate("admin.settlementsList.unhold", isSw ? 'sw' : 'en')) : (translate("admin.settlementsList.hold", isSw ? 'sw' : 'en'))}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  bulkBar: { borderWidth: 1.5, borderRadius: 12, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  bulkText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  empty: { borderWidth: 1, borderRadius: 12, padding: 20, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  checkWrap: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, flex: 1 },
  ref: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  meta: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  amount: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  badgeGreen: { backgroundColor: Colors.successLight, color: Colors.success, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeRed: { backgroundColor: Colors.errorLight, color: Colors.error, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeAmber: { backgroundColor: Colors.primaryMuted, color: Colors.primary, fontSize: Typography.caption.fontSize, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  warn: { color: Colors.warning, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  ghostBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  btnText: { color: Colors.white, fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
