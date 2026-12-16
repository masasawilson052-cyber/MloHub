import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { useLanguage } from '../../../context/LanguageContext';
import { Modal } from '../../ui/Modal';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TextField } from '../../ui/TextField';
import { Chip } from '../../ui/Chip';
import { Button } from '../../ui/Button';
import { Toast } from '../../ui/Toast';
import { SupportInboxRepository } from '../../../repositories/supportInbox.repository';

interface SupportHelpEditorModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

const TOPICS = ['payment', 'order', 'delivery', 'refund', 'restaurant', 'cash', 'other'] as const;

export function SupportHelpEditorModal({ visible, onClose, onSaved }: SupportHelpEditorModalProps) {
  const { t } = useLanguage();
  const [toastState, setToastState] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const styles = useThemedStyles(createStyles);

  const [tab, setTab] = useState<'ARTICLES' | 'REPLIES'>('ARTICLES');
  const [slug, setSlug] = useState('');
  const [topic, setTopic] = useState<string>('payment');
  const [titleEn, setTitleEn] = useState('');
  const [titleSw, setTitleSw] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [bodySw, setBodySw] = useState('');
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setSlug('');
    setTitleEn('');
    setTitleSw('');
    setBodyEn('');
    setBodySw('');
  };

  const handleSave = async () => {
    if (!slug.trim() || !titleEn.trim() || !titleSw.trim() || !bodyEn.trim() || !bodySw.trim()) {
      setToastState({ msg: t('common.fillRequiredFields'), type: 'error' });
      return;
    }
    setSaving(true);
    try {
      if (tab === 'ARTICLES') {
        await SupportInboxRepository.upsertHelpArticle({
          slug: slug.trim(),
          topic,
          title_en: titleEn.trim(),
          title_sw: titleSw.trim(),
          body_en: bodyEn.trim(),
          body_sw: bodySw.trim(),
          is_published: true,
        });
      } else {
        await SupportInboxRepository.upsertSavedReply({
          slug: slug.trim(),
          title_en: titleEn.trim(),
          title_sw: titleSw.trim(),
          body_en: bodyEn.trim(),
          body_sw: bodySw.trim(),
        });
      }
      setToastState({ msg: t('admin.supportInbox.savedSuccess'), type: 'success' });
      resetForm();
      onSaved?.();
      onClose();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} onClose={onClose} title={t('admin.supportInbox.helpEditorTitle')}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <SegmentedControl
          selectedValue={tab}
          onValueChange={(v) => setTab(v as 'ARTICLES' | 'REPLIES')}
          options={[
            { value: 'ARTICLES', label: t('admin.supportInbox.tabArticles') },
            { value: 'REPLIES', label: t('admin.supportInbox.tabSavedReplies') },
          ]}
        />

        <TextField
          label={t('admin.supportInbox.articleSlug')}
          value={slug}
          onChangeText={setSlug}
          placeholder="e.g. refund-timeline"
          autoCapitalize="none"
        />

        {tab === 'ARTICLES' && (
          <View style={styles.topicWrap}>
            <Text style={styles.fieldLabel}>{t('admin.supportInbox.articleTopic')}</Text>
            <View style={styles.chipsRow}>
              {TOPICS.map((item) => (
                <Chip
                  key={item}
                  label={t(`support.selfHelp.topic.${item}`)}
                  selected={topic === item}
                  onPress={() => setTopic(item)}
                />
              ))}
            </View>
          </View>
        )}

        <TextField
          label={t('admin.supportInbox.titleEn')}
          value={titleEn}
          onChangeText={setTitleEn}
        />
        <TextField
          label={t('admin.supportInbox.titleSw')}
          value={titleSw}
          onChangeText={setTitleSw}
        />
        <TextField
          label={t('admin.supportInbox.bodyEn')}
          value={bodyEn}
          onChangeText={setBodyEn}
          multiline
          numberOfLines={3}
        />
        <TextField
          label={t('admin.supportInbox.bodySw')}
          value={bodySw}
          onChangeText={setBodySw}
          multiline
          numberOfLines={3}
        />

        <Button
          title={tab === 'ARTICLES' ? t('admin.supportInbox.saveArticle') : t('admin.supportInbox.saveReplyTemplate')}
          onPress={handleSave}
          loading={saving}
        />
      </ScrollView>
      <Toast visible={Boolean(toastState)} message={toastState?.msg || ''} type={toastState?.type || 'info'} onDismiss={() => setToastState(null)} />
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    scroll: { maxHeight: 520 },
    content: { gap: Spacing.md, paddingBottom: Spacing.md },
    topicWrap: { gap: Spacing.xs },
    fieldLabel: { ...Typography.label, color: colors.textSecondary },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  });
