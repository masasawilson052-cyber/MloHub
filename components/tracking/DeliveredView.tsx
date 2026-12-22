import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, Star } from 'lucide-react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { ReviewRepository } from '../../repositories/reviews.repository';
import {
  QuickRatingTagId,
  mapQuickTagsToReviewPayload,
} from '../../services/reviews/ratingTags';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../ui/Button';
import { TrackingOrderCard } from './TrackingOrderCard';
import { formatDeliveredTiming } from './trackingState';

export interface DeliveredViewProps {
  order: Order;
  onOpenHelp: () => void;
  onOpenDetails: () => void;
}

const POSITIVE_CHIPS: { id: QuickRatingTagId; key: string }[] = [
  { id: 'TASTY', key: 'trackingTagTasty' },
  { id: 'HOT', key: 'trackingTagHot' },
  { id: 'GOOD_PORTION', key: 'trackingTagPortion' },
  { id: 'ON_TIME', key: 'trackingTagFast' },
];

const NEGATIVE_CHIPS: { id: QuickRatingTagId; key: string }[] = [
  { id: 'COLD', key: 'trackingTagCold' },
  { id: 'LATE', key: 'trackingTagLate' },
  { id: 'MISSING_ITEM', key: 'trackingTagMissing' },
];

export const DeliveredView: React.FC<DeliveredViewProps> = ({
  order,
  onOpenHelp,
  onOpenDetails,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();

  const [selectedStars, setSelectedStars] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<QuickRatingTagId[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedStars, setSubmittedStars] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const checkScale = useSharedValue(reducedMotion ? 1 : 0.6);
  const burstOpacity = useSharedValue(reducedMotion ? 0 : 1);

  useEffect(() => {
    if (reducedMotion) return;
    checkScale.value = withSpring(1, { damping: 10, stiffness: 160 });
    burstOpacity.value = withSequence(
      withTiming(1, { duration: 150 }),
      withTiming(0, { duration: 900 })
    );
  }, [reducedMotion, checkScale, burstOpacity]);

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const burstStyle = useAnimatedStyle(() => ({
    opacity: burstOpacity.value,
  }));

  const restaurant = order.restaurantName || 'Restaurant';
  const deliveredTime = formatDarTime(order.completedAt || order.updatedAt) || '—';
  const timing = formatDeliveredTiming(
    order.completedAt || order.updatedAt,
    order.etaWindowTo || order.promisedAt
  );

  const timingLine =
    timing.status === 'EARLY'
      ? t('trackingDeliveredEarly')
          .replace('{time}', deliveredTime)
          .replace('{minutes}', String(timing.minutes))
      : timing.status === 'LATE'
      ? t('trackingDeliveredLate')
          .replace('{time}', deliveredTime)
          .replace('{minutes}', String(timing.minutes))
      : order.etaWindowTo || order.promisedAt
      ? t('trackingDeliveredOnTime').replace('{time}', deliveredTime)
      : t('trackingDeliveredAt').replace('{time}', deliveredTime);

  const toggleTag = (id: QuickRatingTagId) => {
    setSelectedTags((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    if (selectedStars < 1 || submitting || submittedStars) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const mapped = mapQuickTagsToReviewPayload(
        selectedTags,
        order.fulfillmentType || 'Delivery'
      );
      await ReviewRepository.submitVerifiedReview({
        sourceType: order.customMealRequestId ? 'CUSTOM_MEAL' : 'ORDER',
        sourceId: order.customMealRequestId || order.id,
        overallRating: selectedStars,
        aspectRatings: mapped.aspectRatings,
        tags: mapped.tags,
      });
      setSubmittedStars(selectedStars);
      showToast(t('trackingThanksRated').replace('{restaurant}', restaurant), 'success');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : t('commonErrorDefault'));
    } finally {
      setSubmitting(false);
    }
  };

  const visibleChips =
    selectedStars > 0 && selectedStars <= 3
      ? [...POSITIVE_CHIPS, ...NEGATIVE_CHIPS]
      : selectedStars > 0
      ? POSITIVE_CHIPS
      : [];

  return (
    <View style={styles.wrap}>
      <View style={styles.hero}>
        <Animated.View style={[styles.burstRing, burstStyle]} />
        <Animated.View style={[styles.checkCircle, checkStyle]}>
          <CheckCircle2 size={42} color={colors.success} />
        </Animated.View>
        <Text style={styles.title}>{t('trackingHeadlineDelivered')}</Text>
        <Text style={styles.subtitle}>{timingLine}</Text>
      </View>

      {submittedStars ? (
        <View style={styles.thankCard}>
          <Text style={styles.thankText}>
            {t('trackingThanksRated').replace('{restaurant}', restaurant)}
          </Text>
        </View>
      ) : (
        <View style={styles.rateCard}>
          <Text style={styles.rateTitle}>
            {t('trackingHowWas').replace('{restaurant}', restaurant)}
          </Text>

          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = star <= selectedStars;
              return (
                <TouchableOpacity
                  key={star}
                  style={styles.starBtn}
                  onPress={() => setSelectedStars(star)}
                  accessibilityRole="button"
                  accessibilityLabel={`${star}`}
                >
                  <Star
                    size={30}
                    color={filled ? colors.warning : colors.borderStrong}
                    fill={filled ? colors.warning : 'transparent'}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          {visibleChips.length > 0 ? (
            <View style={styles.chipsWrap}>
              {visibleChips.map((chip) => {
                const active = selectedTags.includes(chip.id);
                return (
                  <TouchableOpacity
                    key={chip.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => toggleTag(chip.id)}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {t(chip.key)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          {selectedStars > 0 ? (
            <Button
              title={t('trackingSendRating')}
              onPress={() => void handleSubmit()}
              loading={submitting}
              fullWidth
            />
          ) : null}
        </View>
      )}

      <TrackingOrderCard
        order={order}
        ratedStars={submittedStars}
        onPressDetails={onOpenDetails}
      />

      <TouchableOpacity
        style={styles.helpLink}
        onPress={onOpenHelp}
        accessibilityRole="button"
      >
        <Text style={styles.helpLinkText}>{t('trackingSomethingWrong')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.md,
    },
    hero: {
      alignItems: 'center',
      paddingVertical: Spacing.md,
      gap: Spacing.xs,
      position: 'relative',
    },
    burstRing: {
      position: 'absolute',
      top: Spacing.xs,
      width: 96,
      height: 96,
      borderRadius: 48,
      borderWidth: 3,
      borderColor: colors.success,
    },
    checkCircle: {
      width: 76,
      height: 76,
      borderRadius: 38,
      backgroundColor: colors.successSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    subtitle: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    rateCard: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.md,
    },
    rateTitle: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    starsRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    starBtn: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
      justifyContent: 'center',
    },
    chip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    chipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    chipText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    chipTextActive: {
      color: colors.primary,
    },
    thankCard: {
      backgroundColor: colors.successSoft,
      borderWidth: 1,
      borderColor: colors.success,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      alignItems: 'center',
    },
    thankText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.success,
    },
    errorText: {
      ...Typography.caption,
      color: colors.error,
      textAlign: 'center',
    },
    helpLink: {
      alignSelf: 'center',
      paddingVertical: Spacing.xs,
    },
    helpLinkText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
