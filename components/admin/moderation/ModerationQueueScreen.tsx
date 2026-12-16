import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { Card } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { FilterChip } from '../../ui/FilterChip';
import { StatusBadge } from '../../ui/StatusBadge';
import { Banner } from '../../ui/Banner';
import {
  fetchModerationQueue,
  moderateReviewSecure,
  moderateReviewReplySecure,
  ModerationQueueData,
} from '../../../repositories/admin360Moderation.repository';

export const ModerationQueueScreen: React.FC = () => {
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [tab, setTab] = useState<'REVIEWS' | 'REPLIES'>('REVIEWS');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<ModerationQueueData>({ review_cases: [], replies: [] });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchModerationQueue('OPEN');
      setQueue(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReviewAction = async (
    reviewId: string,
    outcome: 'KEEP_PUBLISHED' | 'HIDE_PENDING_REVIEW' | 'REMOVE_POLICY' | 'RESTORE',
  ) => {
    setBusyId(reviewId);
    setError(null);
    try {
      await moderateReviewSecure(reviewId, outcome, 'Moderation queue action');
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusyId(null);
    }
  };

  const handleReplyAction = async (responseId: string, action: 'HIDE' | 'RESTORE') => {
    setBusyId(responseId);
    setError(null);
    try {
      await moderateReviewReplySecure(responseId, action, 'Moderation queue reply action');
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{t('admin.moderation.title')}</Text>
      <Text style={styles.subtitle}>{t('admin.moderation.subtitle')}</Text>

      <View style={styles.tabs}>
        <FilterChip
          label={t('admin.moderation.tabReviews', { count: queue.review_cases.length })}
          selected={tab === 'REVIEWS'}
          onPress={() => setTab('REVIEWS')}
        />
        <FilterChip
          label={t('admin.moderation.tabReplies', { count: queue.replies.length })}
          selected={tab === 'REPLIES'}
          onPress={() => setTab('REPLIES')}
        />
      </View>

      {error ? <Banner variant="error" message={error} /> : null}

      {loading ? (
        <ActivityIndicator size="large" />
      ) : tab === 'REVIEWS' ? (
        queue.review_cases.length === 0 ? (
          <Card style={styles.card}>
            <Text style={styles.meta}>{t('admin.moderation.emptyReviews')}</Text>
          </Card>
        ) : (
          queue.review_cases.map((item) => (
            <Card key={item.case_id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{item.restaurant_name} · {item.customer_name}</Text>
                <StatusBadge
                  label={item.visibility_status}
                  tone={item.visibility_status === 'PUBLISHED' ? 'success' : 'warning'}
                />
              </View>
              <Text style={styles.body}>{item.comment || '-'}</Text>
              <Text style={styles.meta}>{item.opened_reason}</Text>
              <View style={styles.actions}>
                <Button
                  title={t('admin.moderation.keepPublished')}
                  variant="secondary"
                  disabled={busyId === item.review_id}
                  onPress={() => handleReviewAction(item.review_id, 'KEEP_PUBLISHED')}
                />
                <Button
                  title={t('admin.moderation.hideReview')}
                  variant="secondary"
                  disabled={busyId === item.review_id}
                  onPress={() => handleReviewAction(item.review_id, 'HIDE_PENDING_REVIEW')}
                />
                <Button
                  title={t('admin.moderation.removePolicy')}
                  variant="destructive"
                  disabled={busyId === item.review_id}
                  onPress={() => handleReviewAction(item.review_id, 'REMOVE_POLICY')}
                />
              </View>
            </Card>
          ))
        )
      ) : queue.replies.length === 0 ? (
        <Card style={styles.card}>
          <Text style={styles.meta}>{t('admin.moderation.emptyReplies')}</Text>
        </Card>
      ) : (
        queue.replies.map((rep) => (
          <Card key={rep.response_id} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.itemTitle}>{rep.restaurant_name}</Text>
              <StatusBadge
                label={rep.status}
                tone={rep.status === 'HIDDEN' ? 'danger' : 'success'}
              />
            </View>
            <Text style={styles.body}>{rep.body}</Text>
            <View style={styles.actions}>
              {rep.status === 'HIDDEN' ? (
                <Button
                  title={t('admin.moderation.restoreReply')}
                  variant="primary"
                  disabled={busyId === rep.response_id}
                  onPress={() => handleReplyAction(rep.response_id, 'RESTORE')}
                />
              ) : (
                <Button
                  title={t('admin.moderation.hideReply')}
                  variant="destructive"
                  disabled={busyId === rep.response_id}
                  onPress={() => handleReplyAction(rep.response_id, 'HIDE')}
                />
              )}
            </View>
          </Card>
        ))
      )}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: 16, gap: 12 },
    title: { color: colors.textPrimary, fontSize: Typography.title.fontSize, fontWeight: '700' },
    subtitle: { color: colors.textSecondary, fontSize: Typography.body.fontSize },
    tabs: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    card: { padding: 14, gap: 8 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    itemTitle: { color: colors.textPrimary, fontSize: Typography.heading.fontSize, fontWeight: '600' },
    body: { color: colors.textPrimary, fontSize: Typography.body.fontSize },
    meta: { color: colors.textSecondary, fontSize: Typography.caption.fontSize },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  });
