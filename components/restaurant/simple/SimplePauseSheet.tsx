import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';

export interface SimplePauseSheetProps {
  visible: boolean;
  language: 'en' | 'sw';
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmPause: (reason: string, pauseDurationMinutes: number) => Promise<void>;
}

const REASON_OPTIONS = [
  { key: 'BUSY', labelKey: 'portal.simple.reasonBusy' },
  { key: 'CLOSING_EARLY', labelKey: 'portal.simple.reasonClosing' },
  { key: 'NO_POWER', labelKey: 'portal.pause.noPower' },
  { key: 'NO_GAS', labelKey: 'portal.pause.noGas' },
  { key: 'STAFF_SHORTAGE', labelKey: 'portal.pause.staff' },
] as const;

const DURATION_OPTIONS = [
  { minutes: 15, labelKey: 'portal.simple.resume15' },
  { minutes: 30, labelKey: 'portal.simple.resume30' },
  { minutes: 60, labelKey: 'portal.simple.resume60' },
  { minutes: 480, labelKey: 'portal.simple.resumeRestOfDay' },
] as const;

export const SimplePauseSheet: React.FC<SimplePauseSheetProps> = ({
  visible,
  language,
  isSubmitting = false,
  onClose,
  onConfirmPause,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [selectedReason, setSelectedReason] = useState<string>('BUSY');
  const [selectedMinutes, setSelectedMinutes] = useState<number>(30);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate('portal.simple.pauseReasonTitle', language)}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={translate('portalCancel', language)}
            >
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.optionGrid}>
            {REASON_OPTIONS.map((opt) => {
              const active = selectedReason === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.choiceBtn,
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primarySoft : colors.surfaceInteractive,
                    },
                  ]}
                  onPress={() => setSelectedReason(opt.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.choiceText, { color: active ? colors.primary : colors.textPrimary }]}>
                    {translate(opt.labelKey, language)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {translate('portal.simple.pauseResumeAtTitle', language)}
          </Text>
          <View style={styles.durationRow}>
            {DURATION_OPTIONS.map((opt) => {
              const active = selectedMinutes === opt.minutes;
              return (
                <TouchableOpacity
                  key={opt.minutes}
                  style={[
                    styles.durationChip,
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primary : colors.surfaceInteractive,
                    },
                  ]}
                  onPress={() => setSelectedMinutes(opt.minutes)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.durationText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                    {translate(opt.labelKey, language)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[styles.confirmBtn, { backgroundColor: colors.warning, opacity: isSubmitting ? 0.65 : 1 }]}
            disabled={isSubmitting}
            onPress={() => void onConfirmPause(selectedReason, selectedMinutes)}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Ionicons name="pause-circle-outline" size={22} color={colors.onPrimary} />
            <Text style={styles.confirmBtnText}>{translate('portal.simple.confirmPause', language)}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.5)',
      justifyContent: 'flex-end',
    },
    sheet: {
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      borderWidth: 1,
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      fontSize: Typography.H3.fontSize,
      fontWeight: '800',
    },
    closeBtn: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionGrid: {
      gap: Spacing.xs,
    },
    choiceBtn: {
      minHeight: 52,
      borderRadius: Radii.md,
      borderWidth: 1.5,
      paddingHorizontal: Spacing.md,
      justifyContent: 'center',
    },
    choiceText: {
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
    },
    sectionLabel: {
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      marginTop: 4,
    },
    durationRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    durationChip: {
      minHeight: 48,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.full,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    durationText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
    },
    confirmBtn: {
      minHeight: 56,
      borderRadius: Radii.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: Spacing.xs,
    },
    confirmBtnText: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
