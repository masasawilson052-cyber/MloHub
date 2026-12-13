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
  headerRow: {
    marginBottom: Spacing.md,
  },
  title: {
    ...Typography.H2,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  sub: {
    ...Typography.Caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  listContainer: {
    gap: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  requestCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
    ...Shadows.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  dishTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dishName: {
    ...Typography.H3,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  servingsBadge: {
    backgroundColor: colors.surfaceInteractive,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  servingsText: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontSize: Typography.caption.fontSize,
  },
  detailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 4,
  },
  budgetLabel: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  budgetValue: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.primary,
  },
  optionLabel: {
    ...Typography.Caption,
    color: colors.textSecondary,
  },
  instructionsBox: {
    backgroundColor: colors.surfaceInteractive,
    padding: Spacing.xs,
    borderRadius: Radii.sm,
    marginVertical: Spacing.xs,
  },
  instructionsTitle: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.textSecondary,
    fontSize: Typography.caption.fontSize,
  },
  instructionsText: {
    ...Typography.Body,
    color: colors.textPrimary,
    fontSize: Typography.bodySmall.fontSize,
    marginTop: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.xs,
    marginTop: Spacing.xs,
  },
  timeText: {
    ...Typography.Caption,
    color: colors.textMuted,
    fontSize: Typography.caption.fontSize,
  },
  actionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  acceptedPill: {
    backgroundColor: colors.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.full,
  },
  acceptedPillText: {
    ...Typography.Caption,
    color: colors.success,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    maxWidth: 480,
    width: '100%',
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    ...Typography.H3,
    fontWeight: '700',
  },
  modalSub: {
    ...Typography.Body,
    color: colors.textSecondary,
    marginVertical: Spacing.sm,
  },
  field: {
    marginBottom: Spacing.sm,
  },
  fieldLabel: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 4,
  },
  textInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    ...Typography.Body,
    backgroundColor: colors.card,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
