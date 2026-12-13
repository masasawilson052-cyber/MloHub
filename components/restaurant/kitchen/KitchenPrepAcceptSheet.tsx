import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order, RestaurantBranch } from '../../../types/domain';
import { computeDefaultPrepMinutes, getActiveBusyDelayMinutes } from '../../../utils/kitchenTimers';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

const PREP_CHIPS = [10, 15, 20, 30, 45];

export interface KitchenPrepAcceptSheetProps {
  order: Order | null;
  branch?: RestaurantBranch | null;
  language: 'en' | 'sw';
  onClose: () => void;
  onConfirmAccept: (orderId: string, prepMinutes: number) => Promise<void>;
}

export const KitchenPrepAcceptSheet: React.FC<KitchenPrepAcceptSheetProps> = ({
  order,
  branch,
  language,
  onClose,
  onConfirmAccept,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const defaultPrep = computeDefaultPrepMinutes(branch);
  const busyAdd = getActiveBusyDelayMinutes(branch);
  const [selectedMinutes, setSelectedMinutes] = useState<number>(defaultPrep);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (order) {
      setSelectedMinutes(computeDefaultPrepMinutes(branch));
    }
  }, [order, branch]);

  if (!order) return null;

  const chipValues = PREP_CHIPS.includes(defaultPrep)
    ? PREP_CHIPS
    : [...PREP_CHIPS, defaultPrep].sort((a, b) => a - b);

  const handleConfirm = async () => {
    try {
      setSubmitting(true);
      await onConfirmAccept(order.id, selectedMinutes);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={Boolean(order)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("restaurant.kitchenPrepAccept.accept", isSw ? 'sw' : 'en', { v0: order.orderNumber })}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={translate("restaurant.kitchenPrepAccept.close", isSw ? 'sw' : 'en')}
            >
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate("restaurant.kitchenPrepAccept.choosePrepTimeDefault", isSw ? 'sw' : 'en', { v0: defaultPrep, v1: busyAdd > 0 ? ` pamoja na +${busyAdd} msongamano` : '', v2: busyAdd > 0 ? ` incl. +${busyAdd}m busy` : '' })}
          </Text>

          <View style={styles.chipsWrap}>
            {chipValues.map((mins) => {
              const active = selectedMinutes === mins;
              return (
                <TouchableOpacity
                  key={mins}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceInteractive,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => setSelectedMinutes(mins)}
                  accessibilityRole="button"
                  accessibilityLabel={`${mins} minutes`}
                  testID={`prep-chip-${mins}`}
                >
                  <Text style={[styles.chipText, { color: active ? colors.white : colors.textPrimary }]}>
                    {translate("restaurant.kitchenPrepAccept.min", isSw ? 'sw' : 'en', { v0: mins })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.cancelBtn, { borderColor: colors.border }]}
              onPress={onClose}
              disabled={submitting}
              accessibilityRole="button"
            >
              <Text style={[styles.cancelText, { color: colors.textPrimary }]}>
                {translate("restaurant.branchManager.cancel", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: colors.success }]}
              onPress={handleConfirm}
              disabled={submitting}
              accessibilityRole="button"
              testID="confirm-prep-accept-button"
            >
              {submitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.confirmText}>
                  {translate("restaurant.kitchenPrepAccept.acceptMin", isSw ? 'sw' : 'en', { v0: selectedMinutes })}
                </Text>
              )}
            </TouchableOpacity>
          </View>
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
    maxWidth: 480,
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
    lineHeight: 22,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    minWidth: 96,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: Radii.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
  },
  chipText: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: Spacing.sm,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 56,
    borderRadius: Radii.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
  },
  confirmBtn: {
    flex: 2,
    minHeight: 56,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  confirmText: {
    color: Colors.white,
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
  },
});
