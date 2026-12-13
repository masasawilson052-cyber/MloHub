import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      padding: Spacing.md,
      maxWidth: 1000,
      width: '100%',
      alignSelf: 'center',
      gap: Spacing.md,
      paddingBottom: Spacing.xl,
    },
    heroBanner: {
      backgroundColor: colors.warningSoft,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.warning,
      ...Shadows.sm,
    },
    heroLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
    },
    heroTitle: {
      ...Typography.H3,
      fontWeight: '800',
      color: colors.warning,
    },
    heroSub: {
      ...Typography.Caption,
      color: colors.warning,
      marginTop: 2,
    },
    filterCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      gap: Spacing.sm,
      ...Shadows.sm,
    },
    filterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: Spacing.sm,
    },
    filterLabel: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    presetPills: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    presetPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    presetPillActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    presetPillText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    presetPillTextActive: {
      color: colors.onPrimary,
    },
    customDateRow: {
      flexDirection: 'row',
      gap: Spacing.md,
      flexWrap: 'wrap',
      marginTop: Spacing.xs,
    },
    dateInputWrap: {
      flex: 1,
      minWidth: 160,
      gap: 4,
    },
    dateInputLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    dateInput: {
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.divider,
      borderRadius: Radii.md,
      paddingHorizontal: 10,
      paddingVertical: 8,
      color: colors.textPrimary,
      ...Typography.Body,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    kpiCard: {
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      flex: 1,
      minWidth: 200,
    },
    kpiLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    kpiValue: {
      ...Typography.H2,
      fontWeight: '800',
      color: colors.textPrimary,
      marginVertical: 4,
    },
    kpiSub: {
      ...Typography.Caption,
      color: colors.textMuted,
    },
    sectionCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      ...Shadows.sm,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    sectionTitle: {
      ...Typography.H3,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    sectionSub: {
      ...Typography.Caption,
      color: colors.textSecondary,
      marginTop: 1,
    },
    subSectionHeading: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: Spacing.sm,
    },
    subBox: {
      marginTop: Spacing.md,
      paddingTop: Spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: Spacing.sm,
    },
    subBoxTitle: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    notEnoughDataText: {
      ...Typography.Caption,
      color: colors.textMuted,
      fontStyle: 'italic',
      paddingVertical: Spacing.xs,
    },
    channelRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    channelItem: {
      flex: 1,
      minWidth: 140,
      backgroundColor: colors.surfaceInteractive,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    channelLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    channelValue: {
      ...Typography.BodyMedium,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 2,
    },
    lostList: {
      gap: 8,
    },
    lostRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.dangerSoft,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    lostLeft: {
      gap: 2,
      flex: 1,
    },
    lostDishName: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.danger,
    },
    lostReason: {
      ...Typography.Caption,
      color: colors.danger,
    },
    lostBadge: {
      backgroundColor: colors.danger,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.full,
    },
    lostBadgeText: {
      ...Typography.Caption,
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: Typography.caption.fontSize,
    },
    topDishesList: {
      gap: 8,
    },
    topDishRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: Spacing.sm,
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.md,
    },
    rankPill: {
      width: 28,
      height: 28,
      borderRadius: Radii.full,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.sm,
    },
    rankText: {
      ...Typography.Caption,
      fontWeight: '800',
      color: colors.primary,
    },
    dishNameCol: {
      flex: 1,
    },
    dishNameText: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    dishSearchSub: {
      ...Typography.Caption,
      color: colors.textMuted,
    },
    orderConversionBadge: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: Radii.full,
    },
    orderConversionText: {
      ...Typography.Caption,
      color: colors.primary,
      fontWeight: '700',
    },
    branchList: {
      gap: Spacing.sm,
    },
    branchRow: {
      backgroundColor: colors.surfaceInteractive,
      padding: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.divider,
      gap: Spacing.sm,
    },
    branchInfo: {
      gap: 2,
    },
    branchName: {
      ...Typography.BodyMedium,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    branchSub: {
      ...Typography.Caption,
      color: colors.textSecondary,
    },
    branchMetricsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    branchMetricCol: {
      flex: 1,
      minWidth: 120,
    },
    branchMetricLabel: {
      ...Typography.Caption,
      color: colors.textSecondary,
    },
    branchMetricValue: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 2,
    },
  });

