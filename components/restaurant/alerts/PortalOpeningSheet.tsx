import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Button } from '../../ui';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';

export type OpeningSheetStep = 1 | 2 | 3;

export interface PortalOpeningSheetProps {
  visible: boolean;
  step: OpeningSheetStep;
  restaurantName: string;
  branchName?: string;
  language: 'en' | 'sw';
  onStartShift: () => void;
  onReplaySound: () => void;
  onConfirmSound: () => void;
  onReviewPrices: () => void;
  onSkipPrices: () => void;
  onClose: () => void;
}

export const PortalOpeningSheet: React.FC<PortalOpeningSheetProps> = ({
  visible,
  step,
  restaurantName,
  branchName,
  language,
  onStartShift,
  onReplaySound,
  onConfirmSound,
  onReviewPrices,
  onSkipPrices,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();

  if (!visible) return null;

  const iconName: keyof typeof Ionicons.glyphMap =
    step === 1 ? 'sunny-outline' : step === 2 ? 'volume-high-outline' : 'pricetag-outline';

  const title =
    step === 1
      ? translate('portal.opening.step1Title', language)
      : step === 2
      ? translate('portal.opening.step2Title', language)
      : translate('portal.opening.step3Title', language);

  const desc =
    step === 1
      ? translate('portal.opening.step1Desc', language)
      : step === 2
      ? translate('portal.opening.step2Desc', language)
      : translate('portal.opening.step3Desc', language);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.dotsRow} accessibilityLabel={`Step ${step} of 3`}>
              {[1, 2, 3].map((dot) => (
                <View
                  key={dot}
                  style={[
                    styles.dot,
                    dot === step && styles.dotActive,
                    dot < step && styles.dotDone,
                  ]}
                />
              ))}
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={translate('common.cancel', language)}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.iconCircle}>
            <Ionicons name={iconName} size={32} color={colors.primary} />
          </View>

          <Text style={styles.storeLabel} numberOfLines={1}>
            {restaurantName}{branchName ? ` · ${branchName}` : ''}
          </Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.desc}>{desc}</Text>

          <View style={styles.actions}>
            {step === 1 && (
              <Button
                title={translate('portal.opening.step1Cta', language)}
                onPress={onStartShift}
                variant="primary"
                size="lg"
                fullWidth
              />
            )}

            {step === 2 && (
              <>
                <Button
                  title={translate('portal.opening.step2Confirm', language)}
                  onPress={onConfirmSound}
                  variant="primary"
                  size="lg"
                  fullWidth
                />
                <Button
                  title={translate('portal.opening.step2Replay', language)}
                  onPress={onReplaySound}
                  variant="secondary"
                  size="md"
                  fullWidth
                />
              </>
            )}

            {step === 3 && (
              <>
                <Button
                  title={translate('portal.opening.step3Cta', language)}
                  onPress={onReviewPrices}
                  variant="primary"
                  size="lg"
                  fullWidth
                />
                <Button
                  title={translate('portal.opening.skipForLater', language)}
                  onPress={onSkipPrices}
                  variant="tertiary"
                  size="md"
                  fullWidth
                />
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.modalBackdrop,
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.lg,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.surfaceRaised,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.xl,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    topRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.xs,
    },
    dotsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: Radii.full,
      backgroundColor: colors.border,
    },
    dotActive: {
      width: 24,
      backgroundColor: colors.primary,
    },
    dotDone: {
      backgroundColor: colors.success,
    },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconCircle: {
      width: 64,
      height: 64,
      borderRadius: Radii.full,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: Spacing.xs,
    },
    storeLabel: {
      ...Typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
    },
    title: {
      ...Typography.title,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    desc: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: Spacing.sm,
    },
    actions: {
      width: '100%',
      gap: Spacing.sm,
      marginTop: Spacing.xs,
    },
  });
