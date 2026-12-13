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
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
    flexWrap: 'wrap',
    gap: Spacing.sm,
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
    gap: Spacing.sm,
    paddingBottom: Spacing.xl,
  },
  memberCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.card,
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    ...Shadows.sm,
  },
  memberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: Radii.full,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...Typography.H3,
    color: colors.primary,
    fontWeight: '800',
  },
  memberDetails: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memberName: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  youBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radii.sm,
  },
  youBadgeText: {
    ...Typography.Caption,
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.primary,
  },
  memberEmail: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  memberPhone: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  memberRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  rolePill: {
    backgroundColor: colors.surfaceInteractive,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  rolePillText: {
    ...Typography.Caption,
    fontWeight: '700',
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  actionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: Radii.sm,
  },
  actionBtnText: {
    ...Typography.Caption,
    fontWeight: '600',
    color: colors.textSecondary,
    fontSize: Typography.caption.fontSize,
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
    maxWidth: 500,
    width: '100%',
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    ...Typography.H3,
    fontWeight: '700',
  },
  inputGroup: {
    marginBottom: Spacing.md,
  },
  inputLabel: {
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
  },
  rolesRadioList: {
    gap: 8,
    marginVertical: Spacing.sm,
  },
  roleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surfaceInteractive,
    gap: Spacing.sm,
  },
  roleOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  radioDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.border,
  },
  radioDotActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  roleTextCol: {
    flex: 1,
  },
  roleTitle: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  roleDesc: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
