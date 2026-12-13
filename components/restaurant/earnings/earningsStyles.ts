import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export const createEarningsStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      padding: Spacing.md,
      maxWidth: 1050,
      width: '100%',
      alignSelf: 'center',
    },
    sectionTabsRow: {
      marginBottom: Spacing.md,
    },
    sectionTabsScroll: {
      gap: Spacing.sm,
    },
    sectionTabBtn: {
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
    sectionTabBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    sectionTabText: {
      fontSize: Typography.Caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    sectionTabTextActive: {
      color: colors.primary,
    },
    scrollList: {
      gap: Spacing.md,
      paddingBottom: Spacing.xl,
    },
    topControlRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: Spacing.sm,
      marginBottom: Spacing.xs,
    },
    filterChipGroup: {
      flexDirection: 'row',
      gap: Spacing.xs,
    },
    presetChip: {
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: Radii.full,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    presetChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    presetChipText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    presetChipTextActive: {
      color: colors.onPrimary,
    },
    exportBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    exportBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
    mainMetricsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    metricCard: {
      flex: 1,
      minWidth: 220,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      borderTopWidth: 4,
      padding: Spacing.md,
      ...Shadows.sm,
    },
    metricLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    metricVal: {
      fontSize: Typography.H2.fontSize,
      fontWeight: '800',
      marginVertical: 4,
    },
    metricSub: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      lineHeight: 16,
    },
    breakdownCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      ...Shadows.sm,
    },
    cardSectionHeading: {
      fontSize: Typography.H3.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    cardSectionSub: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
      marginBottom: Spacing.md,
    },
    breakdownTable: {
      gap: Spacing.sm,
    },
    breakdownRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 6,
    },
    breakdownLabel: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    breakdownValue: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    breakdownTotalRow: {
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      marginTop: Spacing.xs,
      paddingTop: Spacing.sm,
    },
    breakdownTotalLabel: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    breakdownTotalValue: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.success,
    },
    txFilterRow: {
      flexDirection: 'row',
      gap: Spacing.xs,
      marginBottom: Spacing.sm,
    },
    txCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
      ...Shadows.sm,
    },
    txCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    txOrderNum: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    txDate: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      marginTop: 2,
    },
    txProviderTag: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    txAmountsGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingTop: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    txAmtLabel: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    txAmtVal: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
      marginTop: 2,
    },
    settlementCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
      ...Shadows.sm,
    },
    settlementHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    settlementRef: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    settlementPeriod: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      marginTop: 2,
    },
  });

export type EarningsStyles = ReturnType<typeof createEarningsStyles>;
