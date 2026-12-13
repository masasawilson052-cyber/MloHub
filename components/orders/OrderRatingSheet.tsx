import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../types/domain';
import { ReviewRepository } from '../../repositories/reviews.repository';
import {
  QUICK_RATING_TAGS,
  QuickRatingTagId,
  mapQuickTagsToReviewPayload,
} from '../../services/reviews/ratingTags';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { Button } from '../ui/Button';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface OrderRatingSheetProps {
  order: Order | null;
  visible: boolean;
  onDismissNotNow: () => void;
  onSubmitted: (orderId: string) => void;
  onOpenHelp?: (order: Order) => void;
}

export const OrderRatingSheet: React.FC<OrderRatingSheetProps> = ({
  order,
  visible,
  onDismissNotNow,
  onSubmitted,
  onOpenHelp,
}) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);
  const isSw = language === 'sw';

  const [rating, setRating] = useState<number>(5);
  const [selectedTags, setSelectedTags] = useState<QuickRatingTagId[]>([]);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  if (!order) return null;

  const positiveTags = QUICK_RATING_TAGS.filter((t) => t.sentiment === 'positive');
  const negativeTags = QUICK_RATING_TAGS.filter((t) => t.sentiment === 'negative');
  const hasIssueTag =
    selectedTags.includes('MISSING_ITEM') || selectedTags.includes('WRONG_ITEM');

  const toggleTag = (tagId: QuickRatingTagId) => {
    setInlineError(null);
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const resetForm = () => {
    setRating(5);
    setSelectedTags([]);
    setComment('');
    setInlineError(null);
  };

  const handleNotNow = () => {
    resetForm();
    onDismissNotNow();
  };

  const handleOpenHelp = () => {
    const targetOrder = order;
    resetForm();
    onDismissNotNow();
    onOpenHelp?.(targetOrder);
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setInlineError(null);
    setIsSubmitting(true);
    try {
      const mapped = mapQuickTagsToReviewPayload(
        selectedTags,
        order.fulfillmentType || 'Delivery'
      );
      await ReviewRepository.submitVerifiedReview({
        sourceType: order.customMealRequestId ? 'CUSTOM_MEAL' : 'ORDER',
        sourceId: order.customMealRequestId || order.id,
        overallRating: rating,
        comment: comment.trim() || undefined,
        aspectRatings: mapped.aspectRatings,
        tags: mapped.tags,
      });

      showToast(
        translate("customer.orderRating.thanksYourRatingHas", isSw ? 'sw' : 'en'),
        'success'
      );
      const id = order.id;
      resetForm();
      onSubmitted(id);
    } catch (err: any) {
      setInlineError(
        err?.message ||
          (translate("customer.orderRating.couldNotSubmitRating", isSw ? 'sw' : 'en'))
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleNotNow}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {translate("customer.orderRating.howWasYourMeal", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {order.restaurantName || 'MloHub'} • #{order.orderNumber}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleNotNow}
              style={styles.closeBtn}
              accessibilityLabel={translate("customer.orders.close", isSw ? 'sw' : 'en')}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {/* 1-5 Stars */}
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setRating(star)}
                  style={styles.starBtn}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${star} ${translate("customer.orderRating.stars", isSw ? 'sw' : 'en')}`}
                >
                  <Ionicons
                    name={star <= rating ? 'star' : 'star-outline'}
                    size={34}
                    color={star <= rating ? colors.warning : colors.textMuted}
                  />
                </TouchableOpacity>
              ))}
            </View>

            {/* Positive Tags */}
            <Text style={styles.groupLabel}>
              {translate("customer.orderRating.whatWentWell", isSw ? 'sw' : 'en')}
            </Text>
            <View style={styles.tagsWrap}>
              {positiveTags.map((tag) => {
                const active = selectedTags.includes(tag.id);
                return (
                  <TouchableOpacity
                    key={tag.id}
                    onPress={() => toggleTag(tag.id)}
                    style={[styles.tagChip, active && styles.tagChipPositiveActive]}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.tagText, active && styles.tagTextPositiveActive]}>
                      {isSw ? tag.labelSw : tag.labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Negative Tags */}
            <Text style={styles.groupLabel}>
              {translate("customer.orderRating.whatCouldBeBetter", isSw ? 'sw' : 'en')}
            </Text>
            <View style={styles.tagsWrap}>
              {negativeTags.map((tag) => {
                const active = selectedTags.includes(tag.id);
                return (
                  <TouchableOpacity
                    key={tag.id}
                    onPress={() => toggleTag(tag.id)}
                    style={[styles.tagChip, active && styles.tagChipNegativeActive]}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.tagText, active && styles.tagTextNegativeActive]}>
                      {isSw ? tag.labelSw : tag.labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Offer Help Flow when Missing item or Wrong item chosen */}
            {hasIssueTag && onOpenHelp ? (
              <View style={styles.helpBanner}>
                <View style={styles.helpBannerRow}>
                  <Ionicons name="help-buoy-outline" size={20} color={colors.danger} />
                  <Text style={styles.helpBannerText}>
                    {translate("customer.orderRating.needHelpOrA", isSw ? 'sw' : 'en')}
                  </Text>
                </View>
                <TouchableOpacity onPress={handleOpenHelp} style={styles.helpCtaBtn}>
                  <Text style={styles.helpCtaText}>
                    {translate("customer.orderRating.openOrderHelp", isSw ? 'sw' : 'en')}
                  </Text>
                  <Ionicons name="arrow-forward" size={14} color={colors.primary} />
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Optional comment */}
            <TextInput
              style={styles.commentInput}
              multiline
              placeholder={
                translate("customer.orderRating.addACommentOptional", isSw ? 'sw' : 'en')
              }
              placeholderTextColor={colors.textMuted}
              value={comment}
              onChangeText={setComment}
              maxLength={400}
            />

            {inlineError ? <Text style={styles.errorText}>{inlineError}</Text> : null}
          </ScrollView>

          <View style={styles.footerRow}>
            <Button
              title={translate("customer.orderRating.notNow", isSw ? 'sw' : 'en')}
              variant="outline"
              onPress={handleNotNow}
              style={{ flex: 1 }}
            />
            <Button
              title={translate("customer.orderRating.submitRating", isSw ? 'sw' : 'en')}
              variant="primary"
              onPress={handleSubmit}
              loading={isSubmitting}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.52)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      paddingHorizontal: Spacing.lg,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.xl,
      maxHeight: '88%',
      maxWidth: 560,
      width: '100%',
      alignSelf: 'center',
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.borderStrong,
      alignSelf: 'center',
      marginBottom: Spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: Spacing.sm,
    },
    title: {
      ...Typography.H2,
      fontSize: Typography.heading.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    subtitle: {
      ...Typography.Caption,
      color: colors.textSecondary,
      marginTop: 2,
    },
    closeBtn: {
      padding: 6,
    },
    scrollBody: {
      paddingBottom: Spacing.md,
    },
    starsRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: Spacing.sm,
      marginVertical: Spacing.md,
    },
    starBtn: {
      padding: 4,
    },
    groupLabel: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.textSecondary,
      marginTop: Spacing.sm,
      marginBottom: Spacing.xs,
    },
    tagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    tagChip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
    },
    tagChipPositiveActive: {
      borderColor: colors.success,
      backgroundColor: colors.success + '18',
    },
    tagChipNegativeActive: {
      borderColor: colors.danger,
      backgroundColor: colors.danger + '16',
    },
    tagText: {
      ...Typography.Caption,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    tagTextPositiveActive: {
      color: colors.success,
    },
    tagTextNegativeActive: {
      color: colors.danger,
    },
    helpBanner: {
      marginTop: Spacing.md,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.danger + '40',
      backgroundColor: colors.danger + '10',
      gap: Spacing.xs,
    },
    helpBannerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    helpBannerText: {
      ...Typography.Caption,
      flex: 1,
      color: colors.textPrimary,
    },
    helpCtaBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      paddingVertical: 4,
    },
    helpCtaText: {
      ...Typography.Caption,
      fontWeight: '700',
      color: colors.primary,
    },
    commentInput: {
      marginTop: Spacing.md,
      minHeight: 74,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.inputBackground,
      padding: Spacing.sm,
      color: colors.textPrimary,
      textAlignVertical: 'top',
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
    },
    errorText: {
      ...Typography.Caption,
      color: colors.danger,
      marginTop: Spacing.xs,
    },
    footerRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
      marginTop: Spacing.sm,
    },
  });
