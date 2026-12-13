import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import {
  RefundRequest,
  FinancialDispute,
  FinancialDisputeStatus,
  RefundResponsibility,
} from '../../../types/domain';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';

interface RefundActionModalsProps {
  selectedRefund: RefundRequest | null;
  approvalAmount: string;
  onChangeApprovalAmount: (v: string) => void;
  approvalResponsibility: RefundResponsibility;
  onChangeResponsibility: (r: RefundResponsibility) => void;
  onCloseRefund: () => void;
  onConfirmRefund: () => Promise<void>;
  selectedDispute: FinancialDispute | null;
  resolutionOutcome: FinancialDisputeStatus;
  onChangeOutcome: (s: FinancialDisputeStatus) => void;
  resolutionExplanation: string;
  onChangeExplanation: (v: string) => void;
  onCloseDispute: () => void;
  onConfirmDispute: () => Promise<void>;
  busy: boolean;
}

export const RefundActionModals: React.FC<RefundActionModalsProps> = ({
  selectedRefund,
  approvalAmount,
  onChangeApprovalAmount,
  approvalResponsibility,
  onChangeResponsibility,
  onCloseRefund,
  onConfirmRefund,
  selectedDispute,
  resolutionOutcome,
  onChangeOutcome,
  resolutionExplanation,
  onChangeExplanation,
  onCloseDispute,
  onConfirmDispute,
  busy,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const isSw = language === 'sw';

  return (
    <>
      <Modal visible={Boolean(selectedRefund)} transparent animationType="fade" onRequestClose={onCloseRefund}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("admin.refundActionModals.approveRefundRequest", isSw ? 'sw' : 'en')}
            </Text>
            {selectedRefund && (
              <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
                {selectedRefund.id} • {formatTzs(Number(selectedRefund.requestedAmountTzs || 0))}
              </Text>
            )}
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={approvalAmount}
              onChangeText={onChangeApprovalAmount}
              keyboardType="numeric"
              placeholder="Amount TZS"
            />
            <View style={styles.chipRow}>
              {(['RESTAURANT', 'PLATFORM', 'SHARED'] as RefundResponsibility[]).map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.chip, { backgroundColor: approvalResponsibility === r ? colors.primary : colors.surfaceInteractive, borderColor: colors.border }]}
                  onPress={() => onChangeResponsibility(r)}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: approvalResponsibility === r ? colors.onPrimary : colors.textPrimary }}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.actions}>
              <TouchableOpacity onPress={onCloseRefund} style={[styles.btnOutline, { borderColor: colors.border }]}>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{t('adminCancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={onConfirmRefund} style={[styles.btn, { backgroundColor: colors.primary }]}>
                {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.btnText}>{t('adminConfirm')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(selectedDispute)} transparent animationType="fade" onRequestClose={onCloseDispute}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("admin.refundActionModals.resolveFinancialDispute", isSw ? 'sw' : 'en')}
            </Text>
            <View style={styles.chipRow}>
              {(['RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT', 'CLOSED'] as FinancialDisputeStatus[]).map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.chip, { backgroundColor: resolutionOutcome === st ? colors.primary : colors.surfaceInteractive, borderColor: colors.border }]}
                  onPress={() => onChangeOutcome(st)}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: resolutionOutcome === st ? colors.onPrimary : colors.textPrimary }}>{st}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={[styles.input, { minHeight: 80, backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={resolutionExplanation}
              onChangeText={onChangeExplanation}
              multiline
              placeholder={translate("admin.refundActionModals.resolutionExplanationMin10", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.inputPlaceholder}
            />
            <View style={styles.actions}>
              <TouchableOpacity onPress={onCloseDispute} style={[styles.btnOutline, { borderColor: colors.border }]}>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{t('adminCancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={onConfirmDispute} style={[styles.btn, { backgroundColor: colors.primary }]}>
                {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.btnText}>{t('adminConfirm')}</Text>}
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
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 12 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  btn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  btnText: { fontWeight: '800', fontSize: Typography.bodySmall.fontSize },
  btnOutline: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, borderWidth: 1 },
});
