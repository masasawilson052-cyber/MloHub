import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { Payment } from '../../../types/domain';
import { formatTzs } from '../../../config/platformFees';

interface PaymentDetailModalProps {
  payment: Payment | null;
  onClose: () => void;
  onReconcile: (payment: Payment) => Promise<void>;
  reconciling: boolean;
}

export const PaymentDetailModal: React.FC<PaymentDetailModalProps> = ({
  payment,
  onClose,
  onReconcile,
  reconciling,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const isSw = language === 'sw';

  if (!payment) return null;

  const rows: [string, string][] = [
    [isSw ? 'Kitambulisho' : 'Payment ID', payment.id],
    [isSw ? 'Oda' : 'Order ID', payment.orderId || '—'],
    [isSw ? 'Kiasi' : 'Amount', formatTzs(payment.amountTzs)],
    [isSw ? 'Hali' : 'Status', String(payment.status)],
    [isSw ? 'Njia' : 'Method', String(payment.paymentMethod)],
    [isSw ? 'Mtoa Huduma' : 'Provider', String(payment.provider || 'SELCOM')],
    [isSw ? 'Rejea' : 'Reference', payment.externalReference || payment.merchantReference || '—'],
    [isSw ? 'Tarehe' : 'Created', new Date(payment.createdAt).toLocaleString()],
  ];

  return (
    <Modal visible={Boolean(payment)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {isSw ? 'Maelezo ya Malipo' : 'Payment Details'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {rows.map(([k, v]) => (
              <View key={k} style={[styles.row, { borderColor: colors.border }]}>
                <Text style={[styles.key, { color: colors.textSecondary }]}>{k}</Text>
                <Text style={[styles.val, { color: colors.textPrimary }]} selectable>{v}</Text>
              </View>
            ))}
            {payment.failureReason ? (
              <View style={[styles.errBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
                <Text style={[styles.errText, { color: colors.danger }]}>{payment.failureReason}</Text>
              </View>
            ) : null}
          </ScrollView>
          <View style={styles.actions}>
            {payment.status === 'PENDING' && (
              <TouchableOpacity
                disabled={reconciling}
                style={[styles.btn, { backgroundColor: colors.primary }]}
                onPress={() => onReconcile(payment)}
              >
                {reconciling ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={styles.btnText}>
                    {isSw ? 'Hakiki na Selcom Sasa' : 'Reconcile with Provider'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.btnOutline, { borderColor: colors.border }]}
              onPress={onClose}
            >
              <Text style={[styles.btnOutlineText, { color: colors.textPrimary }]}>
                {isSw ? 'Funga' : 'Close'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  sheet: { borderWidth: 1, borderRadius: 14, padding: 16, maxHeight: '85%', gap: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '900' },
  body: { maxHeight: 360 },
  bodyContent: { gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderBottomWidth: 1 },
  key: { fontSize: 12.5, fontWeight: '700' },
  val: { fontSize: 12.5, fontWeight: '600', flex: 1, textAlign: 'right' },
  errBox: { borderWidth: 1, borderRadius: 8, padding: 10 },
  errText: { fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  btn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  btnText: { fontSize: 12.5, fontWeight: '800' },
  btnOutline: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, borderWidth: 1 },
  btnOutlineText: { fontSize: 12.5, fontWeight: '700' },
});
