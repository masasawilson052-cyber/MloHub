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
  summaryCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.lg,
    flexWrap: 'wrap',
    gap: Spacing.lg,
    ...Shadows.sm,
  },
  ratingScoreCol: {
    alignItems: 'center',
    minWidth: 140,
  },
  bigRatingText: {
    ...Typography.Display,
    fontSize: Typography.display.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 2,
    marginVertical: 4,
  },
  totalReviewsSub: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  dimensionsCol: {
    flex: 1,
    minWidth: 240,
    gap: 8,
  },
  dimensionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dimensionLabel: {
    ...Typography.Caption,
    color: colors.textSecondary,
    width: 100,
    fontWeight: '600',
  },
  progressBar: {
    flex: 1,
    height: 6,
    backgroundColor: colors.surfaceInteractive,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  dimensionScore: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.textPrimary,
    width: 25,
    textAlign: 'right',
  },
  reviewsList: {
    gap: Spacing.sm,
    paddingBottom: Spacing.xl,
  },
  reviewCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  reviewTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.xs,
  },
  reviewerName: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  verifiedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  verifiedTagText: {
    ...Typography.Caption,
    fontSize: Typography.caption.fontSize,
    color: colors.primary,
    fontWeight: '600',
  },
  ratingStars: {
    flexDirection: 'row',
    gap: 2,
  },
  commentText: {
    ...Typography.Body,
    color: colors.textPrimary,
    marginVertical: 6,
    lineHeight: 20,
  },
  reviewDate: {
    ...Typography.Caption,
    color: colors.textMuted,
    fontSize: Typography.caption.fontSize,
  },
  responseBubble: {
    backgroundColor: colors.surfaceInteractive,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    padding: Spacing.sm,
    borderRadius: Radii.sm,
    marginTop: Spacing.sm,
  },
  responseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  responseAuthor: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.primary,
  },
  responseDate: {
    ...Typography.Caption,
    color: colors.textMuted,
    fontSize: Typography.caption.fontSize,
  },
  responseText: {
    ...Typography.Body,
    color: colors.textPrimary,
    fontSize: Typography.bodySmall.fontSize,
  },
  replySection: {
    marginTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.xs,
  },
  openReplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  openReplyBtnText: {
    ...Typography.Caption,
    color: colors.primary,
    fontWeight: '600',
  },
  replyInputBox: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  replyInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    ...Typography.Body,
    fontSize: Typography.bodySmall.fontSize,
    minHeight: 60,
    backgroundColor: colors.card,
  },
  replyButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.xs,
  },
});
