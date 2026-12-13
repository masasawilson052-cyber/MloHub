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
    scrollContainer: {
      padding: Spacing.md,
      maxWidth: 1000,
      width: '100%',
      alignSelf: 'center',
    },
    greetingCard: {
      backgroundColor: colors.card,
      padding: Spacing.lg,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.divider,
      marginBottom: Spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: Spacing.md,
      ...Shadows.sm,
    },
    greetingLeft: {
      flex: 1,
      minWidth: 260,
    },
    greetingTitle: {
      ...Typography.H2,
      color: colors.textPrimary,
    },
    greetingName: {
      color: colors.primary,
      fontWeight: '800',
    },
    greetingSubtitle: {
      ...Typography.Body,
      color: colors.textSecondary,
      marginTop: 4,
    },
    verifyActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.md,
      paddingVertical: 10,
      borderRadius: Radii.md,
      ...Shadows.sm,
    },
    verifyActionBtnText: {
      ...Typography.Caption,
      color: colors.onPrimary,
      fontWeight: '700',
    },
    quickActionsSection: {
      marginBottom: Spacing.md,
    },
    quickActionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.sm,
      marginTop: Spacing.xs,
    },
    quickActionBtn: {
      flex: 1,
      minWidth: 140,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.card,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      ...Shadows.sm,
    },
    quickActionIconWrap: {
      width: 32,
      height: 32,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickActionLabel: {
      ...Typography.Caption,
      color: colors.textPrimary,
      fontWeight: '700',
      fontSize: Typography.caption.fontSize,
    },
    sectionHeader: {
      marginBottom: Spacing.sm,
    },
    sectionHeading: {
      ...Typography.H3,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    metricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    metricCard: {
      backgroundColor: colors.card,
      padding: Spacing.md,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.divider,
      flex: 1,
      minWidth: 200,
      ...Shadows.sm,
    },
    metricCardAlert: {
      borderColor: colors.warning,
      backgroundColor: colors.warningSoft,
    },
    metricTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    metricLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
      fontSize: Typography.caption.fontSize,
    },
    iconPill: {
      width: 32,
      height: 32,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    metricValue: {
      ...Typography.H1,
      color: colors.textPrimary,
      fontWeight: '800',
      fontSize: Typography.title.fontSize,
    },
    metricSub: {
      ...Typography.Caption,
      color: colors.textMuted,
      marginTop: 4,
    },
    secondaryCard: {
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 8,
      flex: 1,
      minWidth: 180,
    },
    secondaryCardInner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    secondaryText: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
    },
  });

