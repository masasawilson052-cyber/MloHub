import { StyleSheet } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export const formStyles = StyleSheet.create({
  container: {
    gap: Spacing.md,
  },
  inputGroup: {
    marginBottom: Spacing.xs,
  },
  label: {
    ...Typography.bodySemiBold,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    ...Typography.body,
  },
  rowTwoCols: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginVertical: 4,
  },
  chip: {
    borderWidth: 1,
    borderRadius: Radii.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
  },
  chipText: {
    ...Typography.bodySmall,
    fontWeight: '600',
  },
  fieldError: {
    ...Typography.bodySmall,
    marginTop: 4,
    fontWeight: '600',
  },
});
