import { StyleSheet } from 'react-native';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Shadows } from '../../../theme/shadows';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export const createSettingsStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      padding: Spacing.md,
      maxWidth: 900,
      width: '100%',
      alignSelf: 'center',
      gap: Spacing.md,
    },
    sectionCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      ...Shadows.sm,
    },
    sectionHeader: {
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
    statusOptionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    statusPill: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: Radii.md,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.border,
      minWidth: 110,
      alignItems: 'center',
    },
    statusPillText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    formGrid: {
      gap: Spacing.sm,
    },
    inputGroup: {
      gap: 4,
    },
    inputLabel: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    textInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      ...Typography.Body,
      backgroundColor: colors.card,
    },
    scheduleList: {
      gap: 8,
    },
    dayRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    dayLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    dayText: {
      ...Typography.BodyMedium,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    dayTextClosed: {
      color: colors.textMuted,
    },
    hoursRow: {
      backgroundColor: colors.surfaceInteractive,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.sm,
    },
    hoursText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.primary,
    },
    closedPill: {
      backgroundColor: colors.dangerSoft,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.sm,
    },
    closedPillText: {
      ...Typography.Caption,
      color: colors.danger,
      fontWeight: '700',
    },
    saveInfoBtn: {
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      paddingVertical: 10,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.md,
      marginTop: Spacing.xs,
      alignSelf: 'flex-end',
    },
    saveInfoBtnText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: Typography.bodySmall.fontSize,
    },
    saveHoursBtn: {
      backgroundColor: colors.success,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      paddingVertical: 12,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radii.md,
      marginTop: Spacing.sm,
    },
    saveHoursBtnText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: Typography.bodySmall.fontSize,
    },
    branchList: {
      gap: 8,
    },
    branchRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.surfaceInteractive,
      padding: Spacing.sm,
      borderRadius: Radii.md,
    },
    branchName: {
      ...Typography.BodyMedium,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    branchAddress: {
      ...Typography.Caption,
      color: colors.textMuted,
    },
    branchActiveBadge: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: Radii.full,
    },
    branchActiveText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.primary,
      fontWeight: '700',
    },
    notifRows: {
      gap: 12,
    },
    notifRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    notifLabel: {
      ...Typography.BodyMedium,
      color: colors.textPrimary,
    },
    mediaRow: {
      flexDirection: 'row',
      gap: Spacing.md,
      marginBottom: Spacing.md,
    },
    mediaCol: {
      flex: 1,
    },
    logoBox: {
      width: 100,
      height: 100,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      backgroundColor: colors.surfaceInteractive,
      marginBottom: 8,
    },
    logoImage: {
      width: '100%',
      height: '100%',
    },
    logoPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coverBox: {
      height: 100,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      backgroundColor: colors.surfaceInteractive,
      marginBottom: 8,
    },
    coverImage: {
      width: '100%',
      height: '100%',
    },
    coverPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mediaButtonRow: {
      flexDirection: 'row',
      gap: 6,
    },
    mediaSmallBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.border,
    },
    mediaDeleteBtn: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    mediaSmallBtnText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    gallerySection: {
      marginTop: Spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      paddingTop: Spacing.md,
    },
    galleryHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Spacing.sm,
    },
    galleryCountText: {
      ...Typography.Caption,
      color: colors.textMuted,
    },
    addPhotoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: Radii.sm,
    },
    addPhotoBtnText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.onPrimary,
    },
    galleryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    galleryThumbWrapper: {
      position: 'relative',
      width: 80,
      height: 80,
      borderRadius: Radii.sm,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.border,
    },
    galleryThumb: {
      width: '100%',
      height: '100%',
    },
    galleryThumbRemoveBtn: {
      position: 'absolute',
      top: 2,
      right: 2,
      backgroundColor: colors.card,
      borderRadius: 10,
    },
    emptyGalleryBox: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.md,
      gap: 6,
    },
    emptyGalleryText: {
      ...Typography.Caption,
      color: colors.textMuted,
      textAlign: 'center',
    },
    uploadIndicatorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
      padding: 8,
      borderRadius: Radii.sm,
      backgroundColor: colors.infoSoft,
    },
    uploadIndicatorText: {
      ...Typography.Caption,
      color: colors.info,
      fontWeight: '600',
    },
  });

export type SettingsStyles = ReturnType<typeof createSettingsStyles>;
