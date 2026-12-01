import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../../types/domain';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

const DELAY_OPTIONS: Array<5 | 10 | 15> = [5, 10, 15];

export interface KitchenDelaySheetProps {
  order: Order | null;
  language: 'en' | 'sw';
  onClose: () => void;
  onConfirmDelay: (orderId: string, minutes: 5 | 10 | 15) => Promise<void>;
}

export const KitchenDelaySheet: React.FC<KitchenDelaySheetProps> = ({
  order,
  language,
  onClose,
  onConfirmDelay,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [submittingMin, setSubmittingMin] = useState<number | null>(null);

  if (!order) return null;

  const handlePick = async (minutes: 5 | 10 | 15) => {
    try {
      setSubmittingMin(minutes);
      await onConfirmDelay(order.id, minutes);
      onClose();
    } finally {
      setSubmittingMin(null);
    }
  };

  return (
    <Modal visible={Boolean(order)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {isSw ? `Ongeza muda #${order.orderNumber}` : `Delay order #${order.orderNumber}`}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button">
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {isSw
              ? 'Unaweza kuongeza muda mara moja pekee kwa agizo hili. Mteja atapata taarifa mara moja.'
              : 'You can add extra time once for this order. The customer will be notified right away.'}
          </Text>

          <View style={styles.optionsRow}>
            {DELAY_OPTIONS.map((mins) => (
              <TouchableOpacity
                key={mins}
                style={[styles.optBtn, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}
                onPress={() => void handlePick(mins)}
                disabled={submittingMin !== null}
                accessibilityRole="button"
                accessibilityLabel={`+${mins} minutes`}
                testID={`delay-option-${mins}`}
              >
                {submittingMin === mins ? (
                  <ActivityIndicator color="#92400E" />
                ) : (
                  <Text style={styles.optText}>
                    {isSw ? `+${mins} dak` : `+${mins} min`}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.cancelBtn, { borderColor: colors.border }]}
            onPress={onClose}
            disabled={submittingMin !== null}
            accessibilityRole="button"
          >
            <Text style={[styles.cancelText, { color: colors.textPrimary }]}>
              {isSw ? 'Ghairi' : 'Cancel'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: Radii.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optBtn: {
    flex: 1,
    minHeight: 60,
    borderRadius: Radii.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optText: {
    color: '#92400E',
    fontSize: 18,
    fontWeight: '900',
  },
  cancelBtn: {
    minHeight: 52,
    borderRadius: Radii.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 15.5,
    fontWeight: '700',
  },
});
