import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Radii } from '../../theme/radius';
import { useLanguage } from '../../context/LanguageContext';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { SearchInput } from '../ui/SearchInput';
import { SegmentedControl } from '../ui/SegmentedControl';
import { TextField } from '../ui/TextField';
import { EmptyState } from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';
import { Toast } from '../ui/Toast';
import { formatRelativeTime, pickLocalized } from '../../utils/format';
import { SupportRequestThreadView } from './SupportRequestThreadView';
import {
  HelpArticle,
  SupportCaseMessage,
  SupportCaseSummary,
  SupportInboxRepository,
} from '../../repositories/supportInbox.repository';

interface SupportSelfHelpSectionProps {
  source: 'SUPPORT_REQUEST' | 'RESTAURANT_HELP';
  orderId?: string | null;
  restaurantId?: string | null;
}

const TOPICS = ['payment', 'order', 'delivery', 'refund', 'restaurant', 'cash', 'other'] as const;

export function SupportSelfHelpSection({
  source,
  orderId = null,
  restaurantId = null,
}: SupportSelfHelpSectionProps) {
  const { t, language } = useLanguage();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const styles = useThemedStyles(createStyles);

  const [tab, setTab] = useState<'HELP' | 'REQUESTS' | 'NEW'>('HELP');
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(false);

  const [cases, setCases] = useState<SupportCaseSummary[]>([]);
  const [loadingCases, setLoadingCases] = useState(false);
  const [selectedCase, setSelectedCase] = useState<SupportCaseSummary | null>(null);
  const [messages, setMessages] = useState<SupportCaseMessage[]>([]);

  const [category, setCategory] = useState<string>(source === 'RESTAURANT_HELP' ? 'restaurant' : 'order');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdCaseNumber, setCreatedCaseNumber] = useState<string | null>(null);

  const loadArticles = useCallback(async () => {
    setLoadingArticles(true);
    try {
      const list = await SupportInboxRepository.searchHelpArticles(query, topic);
      setArticles(list);
    } catch {
      setArticles([]);
    } finally {
      setLoadingArticles(false);
    }
  }, [query, topic]);

  const loadCases = useCallback(async () => {
    setLoadingCases(true);
    try {
      const list = await SupportInboxRepository.listMyCases(restaurantId);
      setCases(list);
    } catch {
      setCases([]);
    } finally {
      setLoadingCases(false);
    }
  }, [restaurantId]);

  const loadCaseDetail = useCallback(async (caseId: string) => {
    try {
      const res = await SupportInboxRepository.getMyCaseDetail(caseId);
      setSelectedCase(res.case);
      setMessages(res.messages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    }
  }, [t]);

  useEffect(() => {
    if (tab === 'HELP') loadArticles();
    if (tab === 'REQUESTS') loadCases();
  }, [tab, loadArticles, loadCases]);

  const handleCreateCase = async () => {
    if (!subject.trim() || !body.trim()) {
      setErrorMsg(t('common.fillRequiredFields'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await SupportInboxRepository.createCase({
        source,
        category,
        subject: subject.trim(),
        body: body.trim(),
        orderId,
        restaurantId,
      });
      setCreatedCaseNumber(res.case_number);
      setSubject('');
      setBody('');
      setTab('REQUESTS');
      await loadCases();
      await loadCaseDetail(res.case_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <SegmentedControl
        selectedValue={tab}
        onValueChange={(v) => {
          setSelectedCase(null);
          setTab(v as 'HELP' | 'REQUESTS' | 'NEW');
        }}
        options={[
          { value: 'HELP', label: t('support.selfHelp.title') },
          { value: 'REQUESTS', label: t('support.selfHelp.myRequests', { count: String(cases.length) }) },
          { value: 'NEW', label: t('support.selfHelp.newRequest') },
        ]}
      />

      {createdCaseNumber && (
        <Card style={styles.bannerCard}>
          <Text style={styles.bannerText}>
            {t('support.selfHelp.submittedBanner', { caseNumber: createdCaseNumber })}
          </Text>
        </Card>
      )}

      {tab === 'HELP' && (
        <View style={styles.section}>
          <SearchInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('support.selfHelp.searchPlaceholder')}
          />
          <View style={styles.chipsRow}>
            {TOPICS.map((item) => (
              <Chip
                key={item}
                label={t(`support.selfHelp.topic.${item}`)}
                selected={topic === item}
                onPress={() => setTopic(topic === item ? null : item)}
              />
            ))}
          </View>
          {loadingArticles ? (
            <Skeleton height={72} />
          ) : articles.length === 0 ? (
            <EmptyState
              title={t('support.selfHelp.noArticles')}
              icon="help-circle-outline"
              actionLabel={t('support.selfHelp.contactSupport')}
              onAction={() => setTab('NEW')}
            />
          ) : (
            articles.map((art) => (
              <Card key={art.id} style={styles.articleCard}>
                <Text style={styles.articleTitle}>{pickLocalized(language, art.title_en, art.title_sw)}</Text>
                <Text style={styles.articleBody}>{pickLocalized(language, art.body_en, art.body_sw)}</Text>
              </Card>
            ))
          )}
          <Button
            title={t('support.selfHelp.contactSupport')}
            variant="secondary"
            onPress={() => setTab('NEW')}
          />
        </View>
      )}

      {tab === 'NEW' && (
        <View style={styles.section}>
          <Text style={styles.label}>{t('support.selfHelp.categoryLabel')}</Text>
          <View style={styles.chipsRow}>
            {TOPICS.map((item) => (
              <Chip
                key={item}
                label={t(`support.selfHelp.topic.${item}`)}
                selected={category === item}
                onPress={() => setCategory(item)}
              />
            ))}
          </View>
          <TextField
            label={t('support.selfHelp.subjectLabel')}
            value={subject}
            onChangeText={setSubject}
            placeholder={t('support.selfHelp.subjectPlaceholder')}
          />
          <TextField
            label={t('support.selfHelp.messageLabel')}
            value={body}
            onChangeText={setBody}
            placeholder={t('support.selfHelp.messagePlaceholder')}
            multiline
            numberOfLines={4}
          />
          <Button
            title={t('support.selfHelp.submitRequest')}
            onPress={handleCreateCase}
            loading={submitting}
          />
        </View>
      )}

      {tab === 'REQUESTS' && !selectedCase && (
        <View style={styles.section}>
          {loadingCases ? (
            <Skeleton height={64} />
          ) : cases.length === 0 ? (
            <EmptyState
              title={t('support.selfHelp.emptyRequests')}
              icon="chatbubbles-outline"
              actionLabel={t('support.selfHelp.newRequest')}
              onAction={() => setTab('NEW')}
            />
          ) : (
            cases.map((c) => (
              <TouchableOpacity key={c.id} onPress={() => loadCaseDetail(c.id)}>
                <Card style={styles.caseCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.caseNum}>{c.case_number}</Text>
                    <Badge label={t(`admin.supportInbox.status.${c.status}`)} variant={c.status === 'RESOLVED' ? 'success' : 'info'} />
                  </View>
                  <Text style={styles.articleTitle}>{c.subject}</Text>
                  <Text style={styles.metaText}>{formatRelativeTime(c.created_at, language)}</Text>
                </Card>
              </TouchableOpacity>
            ))
          )}
        </View>
      )}

      {tab === 'REQUESTS' && selectedCase && (
        <SupportRequestThreadView
          selectedCase={selectedCase}
          messages={messages}
          onBack={() => setSelectedCase(null)}
          onRefresh={() => loadCaseDetail(selectedCase.id)}
        />
      )}
      <Toast visible={Boolean(errorMsg)} message={errorMsg || ''} type="error" onDismiss={() => setErrorMsg(null)} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { gap: Spacing.md, width: '100%' },
    section: { gap: Spacing.sm },
    bannerCard: { padding: Spacing.sm, backgroundColor: colors.surfaceElevated, borderColor: colors.primary, borderWidth: 1 },
    bannerText: { ...Typography.body, color: colors.textPrimary },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    articleCard: { padding: Spacing.md, gap: Spacing.xs },
    caseCard: { padding: Spacing.md, gap: Spacing.xs },
    articleTitle: { ...Typography.body, fontWeight: '600', color: colors.textPrimary },
    articleBody: { ...Typography.body, color: colors.textSecondary },
    label: { ...Typography.label, color: colors.textSecondary },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs },
    caseNum: { ...Typography.label, color: colors.textSecondary },
    metaText: { ...Typography.caption, color: colors.textSecondary },
    msgBubble: { padding: Spacing.sm, borderRadius: Radii.md, backgroundColor: colors.surfaceMuted, gap: Spacing.xs },
    msgAuthor: { ...Typography.label, color: colors.textPrimary },
    replyBox: { gap: Spacing.xs, marginTop: Spacing.sm },
    csatCard: { padding: Spacing.sm, marginTop: Spacing.sm, backgroundColor: colors.surfaceMuted },
    starBtn: { padding: Spacing.xs },
  });
