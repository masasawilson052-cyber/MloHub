import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { formatMoney } from '../../../utils/format';
import { CashOnDeliveryRepository } from '../../../repositories/cashOnDelivery.repository';

interface Props {
  visible: boolean;
  orderId: string;
  expectedTotalTzs: number;
  language: 'en' | 'sw';
  onClose: () => void;
  onConfirmed: () => void;
  onReportIssue?: (orderId: string, reasonCode: 'CUSTOMER_REFUSED' | 'CUSTOMER_NOT_REACHABLE', note: string) => Promise<void>;
}

export const CashConfirmModal: React.FC<Props> = ({
  visible,
  orderId,
  expectedTotalTzs,
  language,
  onClose,
  onConfirmed,
  onReportIssue,
}) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [mode, setMode] = useState<'CONFIRM' | 'ISSUE'>('CONFIRM');
  const [amountStr, setAmountStr] = useState(String(expectedTotalTzs));
  const [issueReason, setIssueReason] = useState<'CUSTOMER_REFUSED' | 'CUSTOMER_NOT_REACHABLE'>('CUSTOMER_REFUSED');
  const [issueNote, setIssueNote] = useState('');
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    const amt = parseInt(amountStr.replace(/[^0-9]/g, ''), 10);
    if (Number.isNaN(amt) || amt < 0) return;
    setBusy(true);
    try {
      const res = await CashOnDeliveryRepository.confirmCashReceived(orderId, amt);
      if (res.disputed) {
        showToast(translate('cash.portal.underReviewBadge', language), 'info');
      }
      onConfirmed();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cash confirmation failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitIssue = async () => {
    if (issueNote.trim().length < 5 || !onReportIssue) {
      showToast(translate('cash.portal.notePlaceholder', language), 'error');
      return;
    }
    setBusy(true);
    try {
      await onReportIssue(orderId, issueReason, issueNote.trim());
      onConfirmed();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not report issue', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{translate('cash.portal.confirmTitle', language)}</Text>

          <View style={styles.tabs}>
            <TouchableOpacity style={[styles.tab, mode === 'CONFIRM' && styles.tabActive]} onPress={() => setMode('CONFIRM')}>
              <Text style={[styles.tabText, mode === 'CONFIRM' && styles.tabTextActive]}>
                {translate('cash.portal.confirmSubmit', language)}
              </Text>
            </TouchableOpacity>
            {onReportIssue ? (
              <TouchableOpacity style={[styles.tab, mode === 'ISSUE' && styles.tabActive]} onPress={() => setMode('ISSUE')}>
                <Text style={[styles.tabText, mode === 'ISSUE' && styles.tabTextActive]}>
                  {translate('cash.portal.reportProblem', language)}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {mode === 'CONFIRM' ? (
            <>
              <Text style={styles.sub}>
                {translate('cash.portal.confirmSubtitle', language, { amount: formatMoney(expectedTotalTzs) })}
              </Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder={translate('cash.portal.amountInputLabel', language)}
                placeholderTextColor={colors.textMuted}
                value={amountStr}
                onChangeText={setAmountStr}
              />
              <View style={styles.actions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
                  <Text style={styles.cancelText}>{translate('admin.balances.cancel', language)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.submitBtn} onPress={handleConfirm} disabled={busy}>
                  {busy ? <ActivityIndicator size="small" color={colors.white} /> : <Text style={styles.submitText}>{translate('cash.portal.confirmSubmit', language)}</Text>}
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <View style={styles.tabs}>
                {(['CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE'] as const).map((rc) => (
                  <TouchableOpacity
                    key={rc}
                    style={[styles.tab, issueReason === rc && styles.tabDanger]}
                    onPress={() => setIssueReason(rc)}
                  >
                    <Text style={[styles.tabText, issueReason === rc && styles.tabTextActive]}>
                      {rc === 'CUSTOMER_REFUSED'
                        ? translate('cash.portal.reasonRefused', language)
                        : translate('cash.portal.reasonNotReachable', language)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={styles.input}
                placeholder={translate('cash.portal.notePlaceholder', language)}
                placeholderTextColor={colors.textMuted}
                value={issueNote}
                onChangeText={setIssueNote}
              />
              <View style={styles.actions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
                  <Text style={styles.cancelText}>{translate('admin.balances.cancel', language)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.submitBtn, { backgroundColor: colors.danger }]} onPress={handleSubmitIssue} disabled={busy}>
                  {busy ? <ActivityIndicator size="small" color={colors.white} /> : <Text style={styles.submitText}>{translate('cash.portal.reportProblem', language)}</Text>}
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 20 },
    card: { backgroundColor: colors.card, borderRadius: 14, padding: 18, gap: 12 },
    title: { fontSize: Typography.heading3.fontSize, fontWeight: '800', color: colors.textPrimary },
    sub: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, lineHeight: 20 },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tab: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.appBackground },
    tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    tabDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
    tabText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    tabTextActive: { color: colors.white },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, color: colors.textPrimary, backgroundColor: colors.appBackground },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
    cancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
    cancelText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary },
    submitBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.success },
    submitText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.white },
  });
