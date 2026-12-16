import React, { useState } from 'react';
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
import { Icon } from '../ui/Icon';
import { TextField } from '../ui/TextField';
import { Toast } from '../ui/Toast';
import { StorageService } from '../../services/StorageService';
import { formatDateTime } from '../../utils/format';
import {
  SupportCaseMessage,
  SupportCaseSummary,
  SupportInboxRepository,
} from '../../repositories/supportInbox.repository';

interface SupportRequestThreadViewProps {
  selectedCase: SupportCaseSummary;
  messages: SupportCaseMessage[];
  onBack: () => void;
  onRefresh: () => Promise<void>;
}

export function SupportRequestThreadView({
  selectedCase,
  messages,
  onBack,
  onRefresh,
}: SupportRequestThreadViewProps) {
  const { t, language } = useLanguage();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const styles = useThemedStyles(createStyles);

  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<string[]>([]);
  const [sendingReply, setSendingReply] = useState(false);
  const [csatRating, setCsatRating] = useState<number>(5);
  const [csatComment, setCsatComment] = useState('');
  const [submittingCsat, setSubmittingCsat] = useState(false);

  const handleAttachReply = async () => {
    if (replyAttachments.length >= 3) return;
    try {
      const picked = await StorageService.pickAndValidateImage({ aspect: [4, 3], quality: 0.8 });
      if (!picked) return;
      const resp = await fetch(picked.uri);
      const blob = await resp.blob();
      const uploaded = await SupportInboxRepository.uploadAttachment(
        selectedCase.id,
        picked.uri.split('/').pop() || 'attachment.jpg',
        blob,
        picked.mimeType || 'image/jpeg'
      );
      setReplyAttachments((prev) => [...prev, uploaded]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const handleSendReply = async () => {
    if (!replyText.trim()) return;
    setSendingReply(true);
    try {
      await SupportInboxRepository.postRequesterReply(selectedCase.id, replyText.trim(), replyAttachments);
      setReplyText('');
      setReplyAttachments([]);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSendingReply(false);
    }
  };

  const handleSubmitCsat = async () => {
    setSubmittingCsat(true);
    try {
      await SupportInboxRepository.submitCsat(selectedCase.id, csatRating, csatComment);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmittingCsat(false);
    }
  };

  return (
    <View style={styles.section}>
      <Button title={t('common.back')} variant="tertiary" size="sm" onPress={onBack} />
      <Card style={styles.caseCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.caseNum}>{selectedCase.case_number}</Text>
          <Badge label={t(`admin.supportInbox.status.${selectedCase.status}`)} variant={selectedCase.status === 'RESOLVED' ? 'success' : 'info'} />
        </View>
        <Text style={styles.articleTitle}>{selectedCase.subject}</Text>
        {messages.map((m) => (
          <View key={m.id} style={styles.msgBubble}>
            <Text style={styles.msgAuthor}>{m.author_name || m.author_type}</Text>
            <Text style={styles.articleBody}>{m.body}</Text>
            <Text style={styles.metaText}>{formatDateTime(m.created_at, language)}</Text>
          </View>
        ))}

        {selectedCase.status !== 'CLOSED' && (
          <View style={styles.replyBox}>
            <TextField
              value={replyText}
              onChangeText={setReplyText}
              placeholder={t('support.selfHelp.replyPlaceholder')}
              multiline
            />
            <View style={styles.rowBetween}>
              <Button
                title={t('support.selfHelp.attachmentsCount', { count: String(replyAttachments.length) })}
                variant="tertiary"
                size="sm"
                onPress={handleAttachReply}
                disabled={replyAttachments.length >= 3}
              />
              <Button
                title={t('support.selfHelp.sendReply')}
                size="sm"
                onPress={handleSendReply}
                loading={sendingReply}
                disabled={!replyText.trim()}
              />
            </View>
          </View>
        )}

        {(selectedCase.status === 'RESOLVED' || selectedCase.status === 'CLOSED') && (
          <Card style={styles.csatCard}>
            {selectedCase.csat_rating ? (
              <Text style={styles.articleTitle}>
                {t('support.selfHelp.csatDone', { rating: String(selectedCase.csat_rating) })}
              </Text>
            ) : (
              <View style={styles.section}>
                <Text style={styles.articleTitle}>{t('support.selfHelp.csatTitle')}</Text>
                <View style={styles.chipsRow}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <TouchableOpacity key={n} accessibilityLabel={`${n}`} onPress={() => setCsatRating(n)} style={styles.starBtn}>
                      <Icon name={n <= csatRating ? 'star' : 'starOutline'} size={24} />
                    </TouchableOpacity>
                  ))}
                </View>
                <TextField
                  value={csatComment}
                  onChangeText={setCsatComment}
                  placeholder={t('support.selfHelp.csatCommentPlaceholder')}
                />
                <Button title={t('support.selfHelp.csatSubmit')} size="sm" onPress={handleSubmitCsat} loading={submittingCsat} />
              </View>
            )}
          </Card>
        )}
      </Card>
      <Toast visible={Boolean(errorMsg)} message={errorMsg || ''} type="error" onDismiss={() => setErrorMsg(null)} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: { gap: Spacing.sm },
    caseCard: { padding: Spacing.md, gap: Spacing.xs },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs },
    caseNum: { ...Typography.label, color: colors.textSecondary },
    articleTitle: { ...Typography.body, fontWeight: '600', color: colors.textPrimary },
    articleBody: { ...Typography.body, color: colors.textSecondary },
    metaText: { ...Typography.caption, color: colors.textSecondary },
    msgBubble: { padding: Spacing.sm, borderRadius: Radii.md, backgroundColor: colors.surfaceMuted, gap: Spacing.xs },
    msgAuthor: { ...Typography.label, color: colors.textPrimary },
    replyBox: { gap: Spacing.xs, marginTop: Spacing.sm },
    csatCard: { padding: Spacing.sm, marginTop: Spacing.sm, backgroundColor: colors.surfaceMuted },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    starBtn: { padding: Spacing.xs },
  });
