import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../../types/domain';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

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
              {translate("restaurant.kitchenDelay.delayOrder", isSw ? 'sw' : 'en', { v0: order.orderNumber })}
            </Text>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={styles.closeBtn} accessibilityRole="button">
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate("restaurant.kitchenDelay.youCanAddExtra", isSw ? 'sw' : 'en')}
          </Text>

          <View style={styles.optionsRow}>
            {DELAY_OPTIONS.map((mins) => (
              <TouchableOpacity
                key={mins}
                style={[styles.optBtn, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}
                onPress={() => void handlePick(mins)}
                disabled={submittingMin !== null}
                accessibilityRole="button"
                accessibilityLabel={`+${mins} minutes`}
                testID={`delay-option-${mins}`}
              >
                {submittingMin === mins ? (
                  <ActivityIndicator color={colors.warning} />
                ) : (
                  <Text style={styles.optText}>
                    {translate("restaurant.kitchenDelay.min", isSw ? 'sw' : 'en', { v0: mins })}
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
              {translate("restaurant.branchManager.cancel", isSw ? 'sw' : 'en')}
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
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: Typography.body.fontSize,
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
    color: Colors.warning,
    fontSize: Typography.heading.fontSize,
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
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
  },
});
