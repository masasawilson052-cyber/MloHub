import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export const createEarningsPayoutStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: Spacing.sm,
      marginBottom: Spacing.xs,
    },
    addDestBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: Radii.md,
      backgroundColor: colors.primary,
    },
    addDestBtnText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.onPrimary,
    },
    noDestCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.warning,
      padding: Spacing.lg,
      alignItems: 'center',
      gap: Spacing.xs,
    },
    noDestTitle: {
      fontSize: Typography.bodyLarge.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 4,
    },
    noDestSub: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      textAlign: 'center',
      maxWidth: 420,
    },
    destCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: Spacing.sm,
      ...Shadows.sm,
    },
    destLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
    },
    destIconCircle: {
      width: 44,
      height: 44,
      borderRadius: Radii.full,
      backgroundColor: colors.primarySoft,
      justifyContent: 'center',
      alignItems: 'center',
    },
    destProviderName: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    destMaskedNumber: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: 2,
    },
    destAccountName: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    destActions: {
      flexDirection: 'row',
      gap: Spacing.xs,
    },
    destActionBtn: {
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: Radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    destActionText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    payoutCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.xs,
      ...Shadows.sm,
    },
    payoutTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    payoutId: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    payoutDestInfo: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
    },
    payoutAmount: {
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    payoutDate: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.lg,
    },
    modalCard: {
      width: '100%',
      maxWidth: 480,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
      ...Shadows.lg,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Spacing.xs,
    },
    modalTitle: {
      fontSize: Typography.H3.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    modalSub: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      marginBottom: Spacing.md,
      lineHeight: 18,
    },
    typeSelectorRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    typeBtn: {
      flex: 1,
      paddingVertical: 8,
      alignItems: 'center',
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    typeBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    typeBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    typeBtnTextActive: {
      color: colors.primary,
    },
    inputLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 4,
      marginTop: Spacing.xs,
    },
    textInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
      marginBottom: Spacing.xs,
    },
    checkboxRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      marginTop: Spacing.sm,
    },
    checkboxLabel: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Spacing.sm,
      marginTop: Spacing.lg,
    },
    cancelBtn: {
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cancelBtnText: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
    },
    confirmBtn: {
      paddingVertical: 8,
      paddingHorizontal: 18,
      borderRadius: Radii.md,
      backgroundColor: colors.primary,
    },
    confirmBtnText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.onPrimary,
    },
  });

export type EarningsPayoutStyles = ReturnType<typeof createEarningsPayoutStyles>;
