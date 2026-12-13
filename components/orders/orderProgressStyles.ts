import { StyleSheet } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export const createOrderProgressStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    stepRow: {
      flexDirection: 'row',
    },
    nodeColumn: {
      alignItems: 'center',
      width: 32,
    },
    nodeCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 2,
    },
    nodeCompleted: {
      backgroundColor: colors.success,
      borderColor: colors.success,
    },
    nodeCurrent: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    verticalLine: {
      width: 2,
      flex: 1,
      minHeight: 28,
      backgroundColor: colors.divider,
      marginVertical: 2,
    },
    verticalLineDone: {
      backgroundColor: colors.success,
    },
    stepContent: {
      flex: 1,
      paddingLeft: Spacing.sm,
      paddingBottom: Spacing.md,
      justifyContent: 'center',
    },
    stepContentLast: {
      paddingBottom: Spacing.xs,
    },
    labelTimeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    stepLabel: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '500',
      color: colors.textMuted,
    },
    stepLabelReached: {
      color: colors.textPrimary,
      fontWeight: '600',
    },
    stepLabelCurrent: {
      color: colors.primary,
      fontWeight: '700',
    },
    stepTime: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    failureContainer: {
      backgroundColor: colors.error + '10',
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.error + '30',
    },
    failureHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: Spacing.sm,
    },
    failureIconCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.error,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.sm,
    },
    failureTextWrap: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    failureTitle: {
      ...Typography.H3,
      fontSize: Typography.body.fontSize,
      color: colors.error,
      fontWeight: '700',
    },
    failureTime: {
      ...Typography.Caption,
      color: colors.error,
      fontWeight: '600',
    },
    reasonBox: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      marginTop: Spacing.xs,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    reasonLabel: {
      ...Typography.Caption,
      color: colors.textMuted,
      fontWeight: '600',
      marginBottom: 2,
    },
    reasonValue: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    refundBox: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      marginTop: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    refundRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    refundLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    refundBadge: {
      ...Typography.Caption,
      color: colors.primary,
      fontWeight: '700',
      backgroundColor: colors.primary + '15',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: Radii.sm,
    },
    refundAmount: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 4,
    },
    helpButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.primary + '10',
      marginTop: Spacing.md,
      gap: Spacing.xs,
    },
    helpButtonText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
  });
