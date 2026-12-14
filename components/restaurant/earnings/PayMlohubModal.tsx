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
  restaurantId: string;
  owedTzs: number;
  language: 'en' | 'sw';
  onClose: () => void;
  onSuccess: () => void;
}

const PROVIDERS = ['M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA'] as const;

export const PayMlohubModal: React.FC<Props> = ({
  visible,
  restaurantId,
  owedTzs,
  language,
  onClose,
  onSuccess,
}) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [phone, setPhone] = useState('');
  const [amountStr, setAmountStr] = useState(String(owedTzs));
  const [method, setMethod] = useState<(typeof PROVIDERS)[number]>('M_PESA');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    const amt = parseInt(amountStr.replace(/[^0-9]/g, ''), 10);
    if (!amt || amt <= 0 || phone.trim().length < 9) {
      showToast(translate('cash.portal.payPhoneLabel', language), 'error');
      return;
    }
    setSubmitting(true);
    try {
      await CashOnDeliveryRepository.initiateCommissionSettlementPayment({
        restaurantId,
        amountTzs: amt,
        phoneNumber: phone.trim(),
        paymentMethod: method,
      });
      showToast(translate('cash.portal.payPromptSent', language), 'success');
      onSuccess();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Payment initiation failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{translate('cash.portal.payMlohubTitle', language)}</Text>
          <Text style={styles.sub}>
            {translate('cash.portal.payMlohubSub', language, { amount: formatMoney(owedTzs) })}
          </Text>

          <View style={styles.providerRow}>
            {PROVIDERS.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.chip, method === p && styles.chipActive]}
                onPress={() => setMethod(p)}
              >
                <Text style={[styles.chipText, method === p && styles.chipTextActive]}>
                  {p.replace(/_/g, ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={styles.input}
            keyboardType="phone-pad"
            placeholder={translate('cash.portal.payPhoneLabel', language)}
            placeholderTextColor={colors.textMuted}
            value={phone}
            onChangeText={setPhone}
          />
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder={translate('cash.portal.payAmountLabel', language)}
            placeholderTextColor={colors.textMuted}
            value={amountStr}
            onChangeText={setAmountStr}
          />

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={submitting}>
              <Text style={styles.cancelText}>{translate('admin.balances.cancel', language)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} disabled={submitting}>
              {submitting ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.submitText}>{translate('cash.portal.paySubmit', language)}</Text>
              )}
            </TouchableOpacity>
          </View>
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
    providerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.appBackground },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    chipTextActive: { color: colors.white },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, color: colors.textPrimary, backgroundColor: colors.appBackground },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
    cancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
    cancelText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary },
    submitBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.primary },
    submitText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.white },
  });
