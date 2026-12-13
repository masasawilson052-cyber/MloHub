import { StyleSheet } from 'react-native';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export const createOrdersStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    headerTitle: {
      ...Typography.H2,
      fontSize: Typography.heading.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    headerSub: {
      ...Typography.Caption,
      color: colors.textSecondary,
    },
    refreshIconBtn: {
      padding: Spacing.xs,
    },
    tabBarContainer: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    listContent: {
      padding: Spacing.md,
      paddingBottom: Spacing.xxl,
    },
    centered: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    emptyScroll: {
      flexGrow: 1,
      justifyContent: 'center',
      padding: Spacing.md,
    },
    unauthContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.xl,
    },
    unauthTitle: {
      ...Typography.H2,
      color: colors.textPrimary,
      marginTop: Spacing.md,
    },
    unauthSub: {
      ...Typography.Body,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: Spacing.xs,
      marginBottom: Spacing.md,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.md,
    },
    reviewModalBox: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
    },
    reviewModalTitle: {
      ...Typography.H3,
      color: colors.textPrimary,
      marginBottom: Spacing.md,
    },
    starRow: {
      flexDirection: 'row',
      gap: Spacing.xs,
      marginBottom: Spacing.md,
    },
    reviewInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      minHeight: 80,
      color: colors.textPrimary,
      marginBottom: Spacing.md,
      textAlignVertical: 'top',
    },
    reviewActionRow: {
      flexDirection: 'row',
    },
  });
