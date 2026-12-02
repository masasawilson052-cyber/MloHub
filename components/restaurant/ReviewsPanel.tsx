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
import { Review, ReviewResponse } from '../../types/domain';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './reviews/reviewsStyles';

let colors: ThemeColors = lightColors;

export interface ExtendedReview extends Omit<Review, 'response'> {
  customerName?: string;
  response?: string | ReviewResponse;
  respondedAt?: string;
}

export interface ReviewsPanelProps {
  reviews: ExtendedReview[];
  averageRating: number;
  onRespondToReview: (reviewId: string, responseText: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const ReviewsPanel: React.FC<ReviewsPanelProps> = ({
  reviews,
  averageRating,
  onRespondToReview,
  language = 'en',
}) => {
  const { colors: _tc } = useTheme(); colors = _tc; styles = createStyles(colors);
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
      {/* Reputation Summary Card */}
      <View style={styles.summaryCard}>
        <View style={styles.ratingScoreCol}>
          <Text style={styles.bigRatingText}>{averageRating.toFixed(1)}</Text>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Ionicons
                key={star}
                name={star <= Math.round(averageRating) ? 'star' : 'star-outline'}
                size={18}
                color="#EAB308"
              />
            ))}
          </View>
          <Text style={styles.totalReviewsSub}>
            {reviews.length} {language === 'sw' ? 'maoni yaliyothibitishwa' : 'verified diner reviews'}
          </Text>
        </View>

        {reviews.length > 0 ? (
          <View style={styles.dimensionsCol}>
            <View style={styles.dimensionRow}>
              <Text style={styles.dimensionLabel}>Food Quality</Text>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${Math.min(100, Math.round((averageRating / 5) * 100))}%` }]} />
              </View>
              <Text style={styles.dimensionScore}>{averageRating.toFixed(1)}</Text>
            </View>

            <View style={styles.dimensionRow}>
              <Text style={styles.dimensionLabel}>Value for Money</Text>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${Math.min(100, Math.round((averageRating / 5) * 96))}%` }]} />
              </View>
              <Text style={styles.dimensionScore}>{averageRating.toFixed(1)}</Text>
            </View>

            <View style={styles.dimensionRow}>
              <Text style={styles.dimensionLabel}>Kitchen Speed</Text>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${Math.min(100, Math.round((averageRating / 5) * 94))}%` }]} />
              </View>
              <Text style={styles.dimensionScore}>{averageRating.toFixed(1)}</Text>
            </View>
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
                    <Text style={styles.verifiedTagText}>Completed Order Verified</Text>
                  </View>
                </View>

                <View style={styles.ratingStars}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Ionicons
                      key={s}
                      name={s <= (rev.overallRating || (rev as any).rating || 5) ? 'star' : 'star-outline'}
                      size={14}
                      color="#EAB308"
                    />
                  ))}
                </View>
              </View>

              <Text style={styles.commentText}>{rev.comment}</Text>
              <Text style={styles.reviewDate}>
                {new Date(rev.createdAt).toLocaleDateString()}
              </Text>

              {/* Existing Restaurant Response */}
              {!!rev.response && (
                <View style={styles.responseBubble}>
                  <View style={styles.responseHeader}>
                    <Ionicons name="return-down-forward" size={14} color={colors.primaryDark} />
                    <Text style={styles.responseAuthor}>Restaurant Response</Text>
                    {(rev.respondedAt || (typeof rev.response === 'object' && (rev.response as ReviewResponse)?.createdAt)) && (
                      <Text style={styles.responseDate}>
                        • {new Date(rev.respondedAt || (rev.response as ReviewResponse).createdAt).toLocaleDateString()}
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
                          language === 'sw'
                            ? 'Andika jibu rasmi kwa mteja...'
                            : 'Write an official response to this diner...'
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
                        {language === 'sw' ? 'Jibu Maoni Haya' : 'Respond to Diner'}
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

let styles = createStyles(lightColors);
