import { Typography } from '../../../theme/typography';
import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { ThemeColors } from '../../../theme/palettes';

export const createPortalStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    workspaceRow: {
      flex: 1,
      flexDirection: 'row',
    },
    sidebarWrapper: {
      width: 250,
      borderRightWidth: 1,
      borderRightColor: colors.border,
      backgroundColor: colors.sidebarBackground,
    },
    viewport: {
      flex: 1,
      flexDirection: 'column',
      backgroundColor: colors.appBackground,
    },
    tabContentArea: {
      flex: 1,
    },
    gateContainer: {
      flex: 1,
      backgroundColor: colors.appBackground,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xl,
    },
    gateCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.xl,
      alignItems: 'center',
      maxWidth: 440,
      width: '100%',
      ...Shadows.md,
    },
    gateTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: Spacing.md,
      marginBottom: Spacing.sm,
      textAlign: 'center',
    },
    gateSubtitle: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: Spacing.lg,
    },
    gatePrimaryBtn: {
      backgroundColor: colors.primary,
      paddingVertical: 12,
      paddingHorizontal: 24,
      borderRadius: Radii.md,
      width: '100%',
      alignItems: 'center',
      marginBottom: Spacing.sm,
    },
    gatePrimaryBtnText: {
      color: colors.onPrimary,
      fontSize: Typography.body.fontSize,
      fontWeight: '600',
    },
    gateSecondaryBtn: {
      paddingVertical: 12,
      paddingHorizontal: 24,
      borderRadius: Radii.md,
      width: '100%',
      alignItems: 'center',
    },
    gateSecondaryBtnText: {
      color: colors.textMuted,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '500',
    },
    publishBanner: {
      backgroundColor: colors.warningSoft,
      borderBottomWidth: 1,
      borderBottomColor: colors.warning,
      paddingHorizontal: Spacing.lg,
      paddingVertical: 10,
    },
    publishBannerContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    publishBannerTitle: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '800',
      color: colors.warning,
    },
    publishBannerSub: {
      fontSize: Typography.caption.fontSize,
      color: colors.warning,
      marginTop: 2,
    },
    publishActionBtn: {
      backgroundColor: colors.warning,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: Radii.md,
      ...Shadows.sm,
    },
    publishActionBtnText: {
      color: colors.onPrimary,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
    },
    setupCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      marginBottom: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      ...Shadows.sm,
    },
    setupCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Spacing.sm,
      paddingBottom: Spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    setupCardTitle: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    setupCardStepText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
    },
    setupChecklist: {
      gap: 8,
    },
    setupItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    setupItemText: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    setupItemTextDone: {
      fontSize: Typography.caption.fontSize,
      color: colors.textPrimary,
      fontWeight: '600',
    },
  });

export type PortalStyles = ReturnType<typeof createPortalStyles>;
