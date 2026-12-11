import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';

export interface MoneyActionModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  language: 'en' | 'sw';
  showOrderIdField?: boolean;
  showAltPhoneFields?: boolean;
  showProviderRefField?: boolean;
  customerVerifiedPhone?: string | null;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: {
    reason: string;
    targetOrderId?: string;
    altPhone?: string;
    customerConfirmed?: boolean;
    providerRef?: string;
  }) => void;
}

export const MoneyActionModal: React.FC<MoneyActionModalProps> = ({
  visible,
  title,
  subtitle,
  language,
  showOrderIdField,
  showAltPhoneFields,
  showProviderRefField,
  customerVerifiedPhone,
  submitting,
  error,
  onClose,
  onSubmit,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [reason, setReason] = useState('');
  const [targetOrderId, setTargetOrderId] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [providerRef, setProviderRef] = useState('');

  useEffect(() => {
    if (visible) {
      setReason('');
      setTargetOrderId('');
      setAltPhone(customerVerifiedPhone || '');
      setCustomerConfirmed(false);
      setProviderRef('');
    }
  }, [visible, customerVerifiedPhone]);

  const canSubmit =
    !submitting &&
    reason.trim().length >= 3 &&
    (!showOrderIdField || targetOrderId.trim().length >= 3) &&
    (!showProviderRefField || providerRef.trim().length >= 3) &&
    (!showAltPhoneFields || (altPhone.trim().length >= 9 && customerConfirmed));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} disabled={submitting}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          {subtitle ? <Text style={[styles.sub, { color: colors.textSecondary }]}>{subtitle}</Text> : null}

          {showOrderIdField ? (
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={isSw ? 'ID ya oda ya kuunganisha (mf. ord_...)' : 'Target Order ID (e.g. ord_...)'}
              placeholderTextColor={colors.textMuted}
              value={targetOrderId}
              onChangeText={setTargetOrderId}
            />
          ) : null}

          {showProviderRefField ? (
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={isSw ? 'Namba ya kumbukumbu ya Selcom' : 'Selcom dispatch reference'}
              placeholderTextColor={colors.textMuted}
              value={providerRef}
              onChangeText={setProviderRef}
            />
          ) : null}

          {showAltPhoneFields ? (
            <View style={{ gap: 8 }}>
              {customerVerifiedPhone ? (
                <Text style={[styles.hint, { color: colors.textSecondary }]}>
                  {isSw
                    ? `Namba iliyothibitishwa ya mteja: ${customerVerifiedPhone}`
                    : `Customer verified phone: ${customerVerifiedPhone}`}
                </Text>
              ) : null}
              <TextInput
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                placeholder={isSw ? 'Namba mpya (+2557...)' : 'Alternate phone (+2557...)'}
                placeholderTextColor={colors.textMuted}
                value={altPhone}
                onChangeText={setAltPhone}
                keyboardType="phone-pad"
              />
              <TouchableOpacity
                style={styles.checkRow}
                onPress={() => setCustomerConfirmed((v) => !v)}
              >
                <Ionicons
                  name={customerConfirmed ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={customerConfirmed ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.checkLabel, { color: colors.textPrimary }]}>
                  {isSw
                    ? 'Mteja amethibitisha namba hii. Kama si namba yake iliyothibitishwa, msimamizi wa pili atahitajika kuidhinisha.'
                    : 'Customer confirmed this number. If it differs from their verified phone, a second admin must approve.'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <TextInput
            style={[styles.input, styles.textArea, { color: colors.textPrimary, borderColor: colors.border }]}
            placeholder={isSw ? 'Sababu (angalau herufi 3, itaandikwa kwenye ukaguzi)...' : 'Audit reason (min 3 chars)...'}
            placeholderTextColor={colors.textMuted}
            value={reason}
            onChangeText={setReason}
            multiline
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={onClose} disabled={submitting}>
              <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{isSw ? 'Ghairi' : 'Cancel'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, styles.primaryBtn, { backgroundColor: colors.primary, opacity: canSubmit ? 1 : 0.45 }]}
              disabled={!canSubmit}
              onPress={() =>
                onSubmit({
                  reason: reason.trim(),
                  targetOrderId: targetOrderId.trim() || undefined,
                  altPhone: altPhone.trim() || undefined,
                  customerConfirmed,
                  providerRef: providerRef.trim() || undefined,
                })
              }
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={{ color: '#FFF', fontWeight: '800' }}>{isSw ? 'Thibitisha' : 'Confirm'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 10, maxWidth: 480, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '800', flex: 1 },
  sub: { fontSize: 12, lineHeight: 17 },
  hint: { fontSize: 12, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  textArea: { minHeight: 72, textAlignVertical: 'top' },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  checkLabel: { flex: 1, fontSize: 12, lineHeight: 16 },
  error: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  btn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  primaryBtn: { borderWidth: 0 },
});
