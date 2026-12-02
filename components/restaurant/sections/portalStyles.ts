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
      fontSize: 20,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: Spacing.md,
      marginBottom: Spacing.sm,
      textAlign: 'center',
    },
    gateSubtitle: {
      fontSize: 14,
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
      fontSize: 15,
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
      fontSize: 14,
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
      fontSize: 13,
      fontWeight: '800',
      color: colors.warning,
    },
    publishBannerSub: {
      fontSize: 11.5,
      color: colors.warning,
      marginTop: 2,
    },
    publishActionBtn: {
      backgroundColor: '#d97706',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: Radii.md,
      ...Shadows.sm,
    },
    publishActionBtnText: {
      color: colors.onPrimary,
      fontSize: 12,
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
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    setupCardStepText: {
      fontSize: 11.5,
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
      fontSize: 12,
      color: colors.textMuted,
    },
    setupItemTextDone: {
      fontSize: 12,
      color: colors.textPrimary,
      fontWeight: '600',
    },
  });

export type PortalStyles = ReturnType<typeof createPortalStyles>;
