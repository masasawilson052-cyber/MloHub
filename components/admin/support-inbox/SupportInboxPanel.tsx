import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { Radii } from '../../../theme/radius';
import { useLanguage } from '../../../context/LanguageContext';
import { Card } from '../../ui/Card';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { SearchInput } from '../../ui/SearchInput';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorState } from '../../ui/ErrorState';
import { Skeleton } from '../../ui/Skeleton';
import { formatRelativeTime } from '../../../utils/format';
import {
  SupportCaseDetailPayload,
  SupportCaseQueue,
  SupportCaseSummary,
  SupportInboxRepository,
  SupportInboxResponse,
} from '../../../repositories/supportInbox.repository';
import { SupportCaseDetailPanel } from './SupportCaseDetailPanel';
import { SupportHelpEditorModal } from './SupportHelpEditorModal';

interface SupportInboxPanelProps {
  canModerate?: boolean;
}

const QUEUES: SupportCaseQueue[] = ['UNASSIGNED', 'MINE', 'BREACHING', 'WAITING', 'ALL', 'MODERATION'];

export function SupportInboxPanel({ canModerate = false }: SupportInboxPanelProps) {
  const { t, language } = useLanguage();
  const { width } = useWindowDimensions();
  const styles = useThemedStyles(createStyles);
  const isWide = width >= 960;

  const [queue, setQueue] = useState<SupportCaseQueue>('UNASSIGNED');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inbox, setInbox] = useState<SupportInboxResponse>({
    cases: [],
    counts: { unassigned: 0, mine: 0, breaching: 0, waiting: 0, moderation: 0 },
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportCaseDetailPayload | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await SupportInboxRepository.getAdminInbox({
        queue,
        search: search.trim() || null,
      });
      setInbox(data);
      if (isWide && !selectedId && data.cases.length > 0) {
        setSelectedId(data.cases[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [queue, search, isWide, selectedId, t]);

  const loadDetail = useCallback(async (caseId: string) => {
    try {
      const payload = await SupportInboxRepository.getAdminCaseDetail(caseId);
      setDetail(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    }
  }, [t]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  const queueLabel = (q: SupportCaseQueue) => {
    switch (q) {
      case 'UNASSIGNED':
        return t('admin.supportInbox.queue.UNASSIGNED', { count: String(inbox.counts.unassigned) });
      case 'MINE':
        return t('admin.supportInbox.queue.MINE', { count: String(inbox.counts.mine) });
      case 'BREACHING':
        return t('admin.supportInbox.queue.BREACHING', { count: String(inbox.counts.breaching) });
      case 'WAITING':
        return t('admin.supportInbox.queue.WAITING', { count: String(inbox.counts.waiting) });
      case 'MODERATION':
        return t('admin.supportInbox.queue.MODERATION', { count: String(inbox.counts.moderation) });
      default:
        return t('admin.supportInbox.queue.ALL');
    }
  };

  const renderCaseRow = (item: SupportCaseSummary) => {
    const active = item.id === selectedId;
    return (
      <TouchableOpacity
        key={item.id}
        onPress={() => setSelectedId(item.id)}
        style={[styles.caseRow, active && styles.caseRowActive]}
      >
        <View style={styles.rowBetween}>
          <Text style={styles.caseNum}>{item.case_number}</Text>
          <View style={styles.badgeRow}>
            <Badge label={item.priority} variant={item.priority === 'P1' ? 'error' : item.priority === 'P2' ? 'warning' : 'neutral'} />
            {item.is_breaching && <Badge label={t('admin.supportInbox.slaBreached')} variant="error" />}
            {item.is_backfilled && <Badge label={t('admin.supportInbox.backfilledBadge')} variant="neutral" />}
          </View>
        </View>
        <Text style={styles.caseSubject} numberOfLines={1}>{item.subject}</Text>
        <Text style={styles.caseMeta} numberOfLines={1}>
          {t(`admin.supportInbox.source.${item.source}`)} · {item.requester_name || '-'} · {formatRelativeTime(item.created_at, language)}
        </Text>
      </TouchableOpacity>
    );
  };

  if (!isWide && selectedId && detail) {
    return (
      <SupportCaseDetailPanel
        detail={detail}
        onRefresh={async () => {
          await loadDetail(selectedId);
          await loadInbox();
        }}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title}>{t('admin.supportInbox.title')}</Text>
          <Text style={styles.subtitle}>{t('admin.supportInbox.subtitle')}</Text>
        </View>
        <Button
          title={t('admin.supportInbox.editHelpArticles')}
          variant="secondary"
          size="sm"
          onPress={() => setEditorOpen(true)}
        />
      </View>

      <View style={styles.queueRow}>
        {QUEUES.filter((q) => q !== 'MODERATION' || canModerate).map((q) => (
          <Chip
            key={q}
            label={queueLabel(q)}
            selected={queue === q}
            onPress={() => {
              setSelectedId(null);
              setQueue(q);
            }}
          />
        ))}
      </View>

      <SearchInput
        value={search}
        onChangeText={setSearch}
        placeholder={t('admin.supportInbox.searchPlaceholder')}
      />

      {errorMsg ? (
        <ErrorState title={t('common.error')} message={errorMsg} onRetry={loadInbox} />
      ) : loading ? (
        <View style={styles.skeletonWrap}>
          <Skeleton height={72} />
          <Skeleton height={72} />
          <Skeleton height={72} />
        </View>
      ) : inbox.cases.length === 0 ? (
        <EmptyState
          title={t('admin.supportInbox.emptyTitle')}
          description={t('admin.supportInbox.emptyBody')}
          icon="mail-open-outline"
        />
      ) : (
        <View style={isWide ? styles.splitGrid : styles.listWrap}>
          <ScrollView style={isWide ? styles.listPane : styles.listWrap} contentContainerStyle={styles.listContent}>
            {inbox.cases.map(renderCaseRow)}
          </ScrollView>
          {isWide && detail && (
            <Card style={styles.detailPane}>
              <SupportCaseDetailPanel
                detail={detail}
                onRefresh={async () => {
                  if (selectedId) await loadDetail(selectedId);
                  await loadInbox();
                }}
              />
            </Card>
          )}
        </View>
      )}

      <SupportHelpEditorModal visible={editorOpen} onClose={() => setEditorOpen(false)} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1, gap: Spacing.md },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.sm },
    headerText: { flex: 1, minWidth: 220 },
    title: { ...Typography.title, color: colors.textPrimary },
    subtitle: { ...Typography.caption, color: colors.textSecondary },
    queueRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    skeletonWrap: { gap: Spacing.sm },
    splitGrid: { flex: 1, flexDirection: 'row', gap: Spacing.md, minHeight: 540 },
    listPane: { width: 380, maxWidth: 420 },
    listWrap: { flex: 1 },
    listContent: { gap: Spacing.xs, paddingBottom: Spacing.xl },
    detailPane: { flex: 1, padding: Spacing.md },
    caseRow: {
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: Spacing.xs,
    },
    caseRowActive: { borderColor: colors.primary, backgroundColor: colors.surfaceElevated },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs },
    badgeRow: { flexDirection: 'row', gap: Spacing.xs },
    caseNum: { ...Typography.label, color: colors.textSecondary },
    caseSubject: { ...Typography.body, fontWeight: '600', color: colors.textPrimary },
    caseMeta: { ...Typography.caption, color: colors.textSecondary },
  });
