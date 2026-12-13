import { StyleSheet } from 'react-native';
import { Colors } from '../../../theme/colors';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

void Colors;
export const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    padding: Spacing.md,
    maxWidth: 1000,
    width: '100%',
    alignSelf: 'center',
  },
  topControlBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.sm,
    height: 42,
    flex: 1,
    minWidth: 220,
    gap: 6,
  },
  searchInput: {
    flex: 1,
    ...Typography.Body,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  categoriesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceInteractive,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    height: 38,
  },
  categoriesBtnText: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  verifyMenuBtn: {
    borderColor: colors.primary,
  },
  catChipsContainer: {
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  catFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  catFilterChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  catFilterText: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  catFilterTextActive: {
    color: colors.onPrimary,
  },
  bulkActionBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.card,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  bulkInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bulkCountText: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.primary,
  },
  bulkSelectAllText: {
    ...Typography.Caption,
    color: colors.textMuted,
    textDecorationLine: 'underline',
  },
  bulkButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  bulkBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.sm,
  },
  bulkBtnText: {
    ...Typography.Caption,
    fontWeight: '700',
  },
  dishesList: {
    gap: Spacing.sm,
    paddingBottom: Spacing.xl,
  },
  dishCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  dishCardSoldOut: {
    opacity: 0.65,
    backgroundColor: colors.surfaceInteractive,
  },
  dishCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  checkboxActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  dishDetails: {
    flex: 1,
  },
  dishTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  dishName: {
    ...Typography.H3,
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  dishNameSw: {
    ...Typography.Body,
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  metaPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  catPill: {
    backgroundColor: colors.surfaceInteractive,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  catPillText: {
    ...Typography.Caption,
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  prepTimeText: {
    ...Typography.Caption,
    color: colors.textMuted,
    fontSize: Typography.caption.fontSize,
  },
  priceActionCol: {
    alignItems: 'flex-end',
    marginLeft: Spacing.sm,
  },
  priceText: {
    ...Typography.H3,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 4,
  },
  availPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.full,
  },
  availOn: {
    backgroundColor: colors.successSoft,
  },
  availOff: {
    backgroundColor: colors.dangerSoft,
  },
  availText: {
    ...Typography.Caption,
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  availTextOn: {
    color: colors.success,
  },
  availTextOff: {
    color: colors.danger,
  },
  dishCardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.xs,
    marginTop: Spacing.sm,
  },
  verifyDishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  verifyDishBtnText: {
    ...Typography.Caption,
    color: colors.primary,
    fontWeight: '600',
  },
  rightCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  editBtnText: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  archiveBtn: {
    padding: 2,
  },
});
