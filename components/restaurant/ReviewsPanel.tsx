import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatDateOnly } from '../../utils/format';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { Review, ReviewResponse, PortalRatingSummary } from '../../types/domain';
import { formatCanonicalRating } from '../../utils/ratingFormat';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './reviews/reviewsStyles';
import { translate } from '../../i18n/translate';

export interface ExtendedReview extends Omit<Review, 'response'> {
  customerName?: string;
  response?: string | ReviewResponse;
  respondedAt?: string;
}

export interface ReviewsPanelProps {
  reviews: ExtendedReview[];
  averageRating: number;
  ratingSummary?: PortalRatingSummary | null;
  onRespondToReview: (reviewId: string, responseText: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const ReviewsPanel: React.FC<ReviewsPanelProps> = ({
  reviews,
  averageRating,
  ratingSummary = null,
  onRespondToReview,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmitReply = async (reviewId: string) => {
    if (!replyText.trim()) return;
    try {
      setIsSubmitting(true);
      await onRespondToReview(reviewId, replyText.trim());
      setActiveReplyId(null);
      setReplyText('');
      showToast({ message: t('portalReviewResponseSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalReviewResponseFailed'), type: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Reputation Summary Card — canonical restaurant_rating_aggregates only */}
      <View style={styles.summaryCard}>
        <View style={styles.ratingScoreCol}>
          <Text style={styles.bigRatingText}>
            {formatCanonicalRating(
              ratingSummary ?? { average: averageRating, count: reviews.length },
              language
            )}
          </Text>
          {ratingSummary && !ratingSummary.isNew && typeof ratingSummary.average === 'number' ? (
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Ionicons
                  key={star}
                  name={star <= Math.round(ratingSummary.average || 0) ? 'star' : 'star-outline'}
                  size={18}
                  color={colors.warning}
                />
              ))}
            </View>
          ) : null}
          <Text style={styles.totalReviewsSub}>
            {`${ratingSummary?.count ?? reviews.length} ${translate("restaurant.reviews.verifiedDinerReviews", language)}`}
          </Text>
        </View>

        {/* Real aspect averages from review_aspect_ratings ONLY when >= 3 exist */}
        {ratingSummary && ratingSummary.aspects.length > 0 ? (
          <View style={styles.dimensionsCol}>
            <Text style={[styles.totalReviewsSub, { marginBottom: 4, fontWeight: '700' }]}>
              {translate('portal.ratings.aspectsTitle', language)}
            </Text>
            {ratingSummary.aspects.map((asp) => (
              <View key={asp.aspectType} style={styles.dimensionRow}>
                <Text style={styles.dimensionLabel}>{asp.aspectType}</Text>
                <View style={styles.progressBar}>
                  <View style={[styles.progressFill, { width: `${Math.min(100, Math.round((asp.average / 5) * 100))}%` }]} />
                </View>
                <Text style={styles.dimensionScore}>{asp.average.toFixed(1)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {/* Reviews List */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.reviewsList}>
        {reviews.length === 0 ? (
          <EmptyState
            title="No Reviews Yet"
            message="Verified diners who complete an order can leave feedback and ratings here."
            icon="star-outline"
          />
        ) : (
          reviews.map((rev) => (
            <View key={rev.id} style={styles.reviewCard}>
              <View style={styles.reviewTop}>
                <View>
                  <Text style={styles.reviewerName}>{rev.customerName || 'Verified Diner'}</Text>
                  <View style={styles.verifiedTag}>
                    <Ionicons name="shield-checkmark" size={11} color={colors.primary} />
                    <Text style={styles.verifiedTagText}>{translate("portal.ui.completedOrderVerified")}</Text>
                  </View>
                </View>

                <View style={styles.ratingStars}>
                  {(() => {
                    const revRating = Number(rev.overallRating ?? (rev as any).rating ?? 0);
                    if (!Number.isFinite(revRating) || revRating < 1) {
                      return (
                        <Text style={styles.totalReviewsSub}>
                          {translate('portal.ratings.noRating', language)}
                        </Text>
                      );
                    }
                    return [1, 2, 3, 4, 5].map((s) => (
                      <Ionicons
                        key={s}
                        name={s <= revRating ? 'star' : 'star-outline'}
                        size={14}
                        color={colors.warning}
                      />
                    ));
                  })()}
                </View>
              </View>

              <Text style={styles.commentText}>{rev.comment}</Text>
              <Text style={styles.reviewDate}>
                {formatDateOnly(rev.createdAt, 'en')}
              </Text>

              {/* Existing Restaurant Response */}
              {!!rev.response && (
                <View style={styles.responseBubble}>
                  <View style={styles.responseHeader}>
                    <Ionicons name="return-down-forward" size={14} color={colors.primaryDark} />
                    <Text style={styles.responseAuthor}>{translate("portal.ui.restaurantResponse")}</Text>
                    {(rev.respondedAt || (typeof rev.response === 'object' && (rev.response as ReviewResponse)?.createdAt)) && (
                      <Text style={styles.responseDate}>
                        • {formatDateOnly(rev.respondedAt || (rev.response as ReviewResponse).createdAt, 'en')}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.responseText}>
                    {typeof rev.response === 'string' ? rev.response : (rev.response as ReviewResponse)?.body}
                  </Text>
                </View>
              )}

              {/* Reply Button or Reply Input Form */}
              {!rev.response && (
                <View style={styles.replySection}>
                  {activeReplyId === rev.id ? (
                    <View style={styles.replyInputBox}>
                      <TextInput
                        style={styles.replyInput}
                        placeholder={
                          translate("restaurant.reviews.writeAnOfficialResponse", language)
                        }
                        value={replyText}
                        onChangeText={setReplyText}
                        multiline
                      />
                      <View style={styles.replyButtonsRow}>
                        <Button
                          title="Cancel"
                          onPress={() => {
                            setActiveReplyId(null);
                            setReplyText('');
                          }}
                          variant="ghost"
                          size="sm"
                        />
                        <Button
                          title={isSubmitting ? 'Posting...' : 'Publish Response'}
                          onPress={() => handleSubmitReply(rev.id)}
                          loading={isSubmitting}
                          variant="primary"
                          size="sm"
                        />
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.openReplyBtn}
                      onPress={() => {
                        setActiveReplyId(rev.id);
                        setReplyText('');
                      }}
                    >
                      <Ionicons name="chatbubble-outline" size={14} color={colors.primary} />
                      <Text style={styles.openReplyBtnText}>
                        {translate("restaurant.reviews.respondToDiner", language)}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};
