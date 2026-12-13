import { StyleSheet } from 'react-native';
import { Colors } from '../../../theme/colors';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

void Colors;
export const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    authorityNotice: {
      backgroundColor: colors.infoSoft,
      borderWidth: 1,
      borderColor: colors.info,
      borderRadius: Radii.md,
      padding: Spacing.md,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    authorityTitle: {
      fontSize: Typography.BodyMedium.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    authoritySub: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
      lineHeight: 16,
    },
    tabSwitcher: {
      flexDirection: 'row',
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    switchBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.full,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    },
    switchBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    switchBtnText: {
      fontSize: Typography.Caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    switchBtnTextActive: {
      color: colors.primary,
    },
    listContainer: {
      gap: Spacing.md,
      paddingBottom: Spacing.xl,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      ...Shadows.sm,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
      paddingBottom: Spacing.xs,
    },
    cardHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    cardOrderRef: {
      fontSize: Typography.BodyMedium.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    cardDate: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    cardBody: {
      gap: Spacing.xs,
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      flexWrap: 'wrap',
    },
    infoLabel: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    infoVal: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    amountsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: Spacing.xs,
      paddingVertical: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    amountLabel: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      textTransform: 'uppercase',
      fontWeight: '500',
    },
    amountVal: {
      fontSize: Typography.bodyLarge.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 2,
    },
    resolutionBox: {
      backgroundColor: colors.surface,
      borderRadius: Radii.sm,
      padding: Spacing.sm,
      marginTop: Spacing.xs,
      borderLeftWidth: 3,
      borderLeftColor: colors.info,
    },
    resolutionTitle: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
    },
    resolutionText: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
      marginTop: 2,
    },
    cardFooter: {
      marginTop: Spacing.sm,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Spacing.sm,
    },
    ackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: Radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    ackBtnDisabled: {
      borderColor: colors.success,
      backgroundColor: colors.successSoft,
    },
    ackBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    evidenceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: Radii.sm,
      backgroundColor: colors.primary,
    },
    evidenceBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.onPrimary,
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
      maxWidth: 520,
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
    inputLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 4,
      marginTop: Spacing.xs,
    },
    textArea: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
      textAlignVertical: 'top',
      minHeight: 80,
    },
    textInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
      height: 40,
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

