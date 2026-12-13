import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    marginVertical: Spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
    ...Shadows.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.md,
  },
  titleWrap: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.md,
  },
  addBtnText: {
    color: colors.onPrimary,
    fontWeight: '700',
    fontSize: Typography.caption.fontSize,
    marginLeft: 4,
  },
  emptyCard: {
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardElevated,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    borderStyle: 'dashed',
  },
  emptyTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  emptyDesc: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 16,
    maxWidth: 280,
  },
  branchList: {
    gap: Spacing.sm,
  },
  branchCard: {
    backgroundColor: colors.cardElevated,
    borderRadius: Radii.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  branchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  branchNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  branchName: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radii.full,
  },
  statusActive: {
    backgroundColor: colors.successSoft,
  },
  statusInactive: {
    backgroundColor: colors.surfaceInteractive,
  },
  statusText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  statusTextActive: {
    color: colors.success,
  },
  statusTextInactive: {
    color: colors.textMuted,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.sm,
    backgroundColor: colors.primarySoft,
  },
  editBtnText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.primary,
    marginLeft: 4,
  },
  branchDetails: {
    gap: 4,
    marginTop: 4,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailIcon: {
    marginRight: 6,
  },
  detailText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    flex: 1,
  },
  coordText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    fontFamily: 'monospace',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  modalContent: {
    backgroundColor: colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    width: '100%',
    maxWidth: 500,
    maxHeight: '90%',
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    paddingBottom: Spacing.sm,
  },
  modalTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerSoft,
    padding: Spacing.sm,
    borderRadius: Radii.sm,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  errorBannerText: {
    fontSize: Typography.caption.fontSize,
    color: colors.danger,
    flex: 1,
  },
  formScroll: {
    maxHeight: 420,
  },
  fieldGroup: {
    marginBottom: Spacing.sm,
  },
  fieldRow: {
    flexDirection: 'row',
  },
  fieldLabel: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textPrimary,
    backgroundColor: colors.inputBg,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  toggleLabel: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  toggleSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    marginTop: 2,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radii.md,
  },
  cancelBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    color: colors.textMuted,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: Radii.md,
  },
  saveBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});

