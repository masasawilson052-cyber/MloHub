import { StyleSheet, Platform } from 'react-native';
import { Colors } from '../../../theme/colors';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { Shadows } from '../../../theme/shadows';

export const orderHelpModalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: Platform.OS === 'web' ? 'center' : 'flex-end',
    alignItems: 'center',
    padding: Platform.OS === 'web' ? Spacing.xl : 0,
  },
  container: {
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 560 : undefined,
    height: Platform.OS === 'web' ? '85%' : '90%',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderBottomLeftRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderWidth: Platform.OS === 'web' ? 1 : 0,
    overflow: 'hidden',
    ...Shadows.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerTitle: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  orderNumber: {
    ...Typography.bodySmall,
    marginTop: 2,
  },
  closeBtn: {
    padding: Spacing.xs,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: Spacing.xl,
    paddingBottom: Spacing.xxl * 2,
  },
  noteSection: {
    marginTop: Spacing.sm,
  },
  inputLabel: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: Radii.md,
    padding: Spacing.md,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  errorMsg: {
    ...Typography.bodySmall,
    marginTop: Spacing.sm,
    fontWeight: '600',
  },
  supportBox: {
    marginTop: Spacing.xl,
    padding: Spacing.lg,
    borderRadius: Radii.lg,
    borderWidth: 1,
  },
  supportTitle: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  supportSubtitle: {
    ...Typography.bodySmall,
    marginTop: 2,
    marginBottom: Spacing.md,
  },
  contactRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  contactBtn: {
    flex: 1,
    minWidth: 130,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    borderRadius: Radii.md,
    gap: Spacing.xs,
  },
  contactBtnText: {
    ...Typography.label,
    color: Colors.white,
    fontWeight: '700',
  },
});
