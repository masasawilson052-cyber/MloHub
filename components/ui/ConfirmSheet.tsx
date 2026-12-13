import { Colors } from '../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet, Platform, Modal, TouchableWithoutFeedback } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Shadows } from '../../theme/shadows';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useDialogKeyboard } from '../../hooks/useDialogKeyboard';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Button } from './Button';

export interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'primary' | 'danger';
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmSheet: React.FC<ConfirmSheetProps> = ({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmVariant = 'primary',
  isLoading = false,
  onConfirm,
  onCancel,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const resolvedConfirmLabel = confirmLabel ?? t('portalConfirm');
  const resolvedCancelLabel = cancelLabel ?? t('portalCancel');
  const reducedMotion = useReducedMotion();
  useDialogKeyboard({ visible, onClose: onCancel, onConfirm: isLoading ? undefined : onConfirm });

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onCancel}
    >
      <TouchableWithoutFeedback onPress={onCancel}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <View
              style={[
                styles.container,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.handle} />
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>

              <View style={styles.actions}>
                <Button
                  title={resolvedCancelLabel}
                  variant="outline"
                  onPress={onCancel}
                  disabled={isLoading}
                  style={styles.actionBtn}
                />
                <Button
                  title={resolvedConfirmLabel}
                  variant={confirmVariant}
                  onPress={onConfirm}
                  loading={isLoading}
                  disabled={isLoading}
                  style={styles.actionBtn}
                />
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: Platform.OS === 'web' ? 'center' : 'flex-end',
    alignItems: 'center',
    padding: Platform.OS === 'web' ? Spacing.lg : 0,
  },
  container: {
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 440 : undefined,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderBottomLeftRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderWidth: Platform.OS === 'web' ? 1 : 0,
    padding: Spacing.xl,
    ...Shadows.lg,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    alignSelf: 'center',
    marginBottom: Spacing.md,
    display: Platform.OS === 'web' ? 'none' : 'flex',
  },
  title: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.sm,
    textAlign: 'center',
  },
  message: {
    ...Typography.bodyMedium,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: Spacing.xl,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  actionBtn: {
    flex: 1,
  },
});
