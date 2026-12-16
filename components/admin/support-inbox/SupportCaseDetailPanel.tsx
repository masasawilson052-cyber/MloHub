import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { Radii } from '../../../theme/radius';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { Card } from '../../ui/Card';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { Icon } from '../../ui/Icon';
import { TextField } from '../../ui/TextField';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { Modal } from '../../ui/Modal';
import { Toast } from '../../ui/Toast';
import { formatDateTime, formatMoney, pickLocalized } from '../../../utils/format';
import {
  SupportCaseDetailPayload,
  SupportCaseStatus,
  SupportInboxRepository,
  SupportMessageAudience,
  SupportSavedReply,
} from '../../../repositories/supportInbox.repository';
import { SupportOrder360Card } from './SupportOrder360Card';
import { Restaurant360Modal } from '../three60/Restaurant360Modal';

interface SupportCaseDetailPanelProps {
  detail: SupportCaseDetailPayload;
  onRefresh: () => Promise<void>;
  onBack?: () => void;
}

export function SupportCaseDetailPanel({ detail, onRefresh, onBack }: SupportCaseDetailPanelProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [toastState, setToastState] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const styles = useThemedStyles(createStyles);

  const [audience, setAudience] = useState<SupportMessageAudience>('CUSTOMER');
  const [replyBody, setReplyBody] = useState('');
  const [nextStatus, setNextStatus] = useState<SupportCaseStatus | null>(null);
  const [sending, setSending] = useState(false);

  const [revealOpen, setRevealOpen] = useState(false);
  const [revealReason, setRevealReason] = useState('');
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);

  const [actionMode, setActionMode] = useState<'REFUND' | 'CANCEL' | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [confirmNudge, setConfirmNudge] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [rest360Id, setRest360Id] = useState<string | null>(null);

  const sc = detail.case;
  const order360 = detail.order_360;

  const applySavedReply = (tpl: SupportSavedReply) => {
    const raw = pickLocalized(language, tpl.body_en, tpl.body_sw);
    const interpolated = raw
      .replace(/\{order_number\}/g, sc.order_number || order360?.order.order_number || '-')
      .replace(/\{amount\}/g, order360 ? formatMoney(order360.order.total_tzs) : '-');
    setReplyBody((prev) => (prev ? `${prev}\n${interpolated}` : interpolated));
  };

  const handleAssignToggle = async () => {
    setBusyAction(true);
    try {
      const target = sc.assigned_to === user?.id ? null : user?.id || null;
      await SupportInboxRepository.assignCase(sc.id, target);
      await onRefresh();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleStatusChange = async (status: SupportCaseStatus) => {
    setBusyAction(true);
    try {
      await SupportInboxRepository.updateStatus(sc.id, status);
      await onRefresh();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendReply = async () => {
    if (!replyBody.trim()) return;
    setSending(true);
    try {
      await SupportInboxRepository.replyAsStaff({
        caseId: sc.id,
        audience,
        body: replyBody.trim(),
        nextStatus,
      });
      setReplyBody('');
      setNextStatus(null);
      await onRefresh();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setSending(false);
    }
  };

  const handleRevealPhone = async () => {
    if (!revealReason.trim()) return;
    setBusyAction(true);
    try {
      const res = await SupportInboxRepository.revealCasePii(sc.id, revealReason.trim());
      setRevealedPhone(res.phone);
      setRevealOpen(false);
      setRevealReason('');
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleOrderAction = async () => {
    if (!order360 || !actionReason.trim()) return;
    setBusyAction(true);
    try {
      if (actionMode === 'REFUND') {
        const paymentId = order360.payments[0]?.id;
        if (!paymentId || !user?.id) {
          setToastState({ msg: t('common.error'), type: 'error' });
          return;
        }
        const amt = Math.round(Number(refundAmount || order360.order.total_tzs));
        await SupportInboxRepository.requestRefundFromCase({
          paymentId,
          amountTzs: amt,
          reasonCode: 'SUPPORT_CASE',
          reasonDetail: actionReason.trim(),
          idempotencyKey: `sc:${sc.id}:${paymentId}:${amt}`,
          adminUserId: user.id,
        });
      } else if (actionMode === 'CANCEL') {
        await SupportInboxRepository.cancelOrderFromCase(order360.order.id, actionReason.trim());
      }
      setActionMode(null);
      setActionReason('');
      setRefundAmount('');
      setToastState({ msg: t('admin.supportInbox.savedSuccess'), type: 'success' });
      await onRefresh();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleNudge = async () => {
    if (!order360) return;
    setBusyAction(true);
    try {
      await SupportInboxRepository.nudgeRestaurantFromCase(order360.order.id);
      setConfirmNudge(false);
      setToastState({ msg: t('admin.supportInbox.savedSuccess'), type: 'success' });
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.container}>
      {onBack && (
        <Button title={t('common.back')} variant="tertiary" size="sm" onPress={onBack} />
      )}

      <Card style={styles.headerCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.caseNumber}>{sc.case_number}</Text>
          <View style={styles.badgeRow}>
            <Badge label={sc.priority} variant={sc.priority === 'P1' ? 'error' : sc.priority === 'P2' ? 'warning' : 'neutral'} />
            <Badge label={t(`admin.supportInbox.status.${sc.status}`)} variant={sc.status === 'RESOLVED' ? 'success' : 'info'} />
            {sc.sla_paused_at && <Badge label={t('admin.supportInbox.slaPaused')} variant="warning" />}
            {sc.is_breaching && <Badge label={t('admin.supportInbox.slaBreached')} variant="error" />}
          </View>
        </View>
        <Text style={styles.subject}>{sc.subject}</Text>
        <Text style={styles.metaText}>
          {sc.requester_name || '-'} · {revealedPhone ? t('admin.supportInbox.revealedPhoneLabel', { phone: revealedPhone }) : sc.requester_phone_masked || '-'}
        </Text>
        <View style={styles.actionRow}>
          <Button
            title={sc.assigned_to === user?.id ? t('admin.supportInbox.unassign') : t('admin.supportInbox.assignToMe')}
            variant="secondary"
            size="sm"
            onPress={handleAssignToggle}
            disabled={busyAction}
          />
          <Button
            title={t('admin.supportInbox.revealPhone')}
            variant="tertiary"
            size="sm"
            onPress={() => setRevealOpen(true)}
          />
          {sc.restaurant_id && <Button title={t('admin.three60.restaurant.viewBtn')} variant="tertiary" size="sm" onPress={() => setRest360Id(sc.restaurant_id)} />}
          {sc.status !== 'RESOLVED' && sc.status !== 'CLOSED' && (
            <Button
              title={t('admin.supportInbox.markResolved')}
              variant="primary"
              size="sm"
              onPress={() => handleStatusChange('RESOLVED')}
              disabled={busyAction}
            />
          )}
          {sc.status === 'RESOLVED' && (
            <Button
              title={t('admin.supportInbox.closeCase')}
              variant="secondary"
              size="sm"
              onPress={() => handleStatusChange('CLOSED')}
              disabled={busyAction}
            />
          )}
        </View>
      </Card>

      <SupportOrder360Card
        order360={order360}
        onRequestRefund={() => {
          if (order360) setRefundAmount(String(order360.order.total_tzs));
          setActionMode('REFUND');
        }}
        onNudge={() => setConfirmNudge(true)}
        onCancelOrder={() => setActionMode('CANCEL')}
      />

      <Card style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>{t('admin.supportInbox.threadTitle')}</Text>
        <View style={styles.messagesList}>
          {detail.messages.map((msg) => (
            <View
              key={msg.id}
              style={[
                styles.msgBubble,
                msg.audience === 'STAFF'
                  ? styles.msgInternal
                  : msg.author_type === 'STAFF'
                    ? styles.msgStaff
                    : styles.msgRequester,
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.msgAuthor}>{msg.author_name || msg.author_type}</Text>
                <Badge
                  label={t(`admin.supportInbox.audience.${msg.audience}`)}
                  variant={msg.audience === 'STAFF' ? 'warning' : msg.audience === 'RESTAURANT' ? 'accent' : 'info'}
                />
              </View>
              <Text style={styles.msgBody}>{msg.body}</Text>
              <Text style={styles.msgTime}>{formatDateTime(msg.created_at, language)}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.subLabel}>{t('admin.supportInbox.audienceLabel')}</Text>
        <View style={styles.chipsRow}>
          {(['CUSTOMER', 'RESTAURANT', 'STAFF'] as SupportMessageAudience[]).map((aud) => (
            <Chip
              key={aud}
              label={t(`admin.supportInbox.audience.${aud}`)}
              selected={audience === aud}
              onPress={() => setAudience(aud)}
            />
          ))}
        </View>

        {detail.saved_replies.length > 0 && (
          <View style={styles.savedWrap}>
            <Text style={styles.subLabel}>{t('admin.supportInbox.savedReplyLabel')}</Text>
            <View style={styles.chipsRow}>
              {detail.saved_replies.map((sr) => (
                <Chip
                  key={sr.id}
                  label={pickLocalized(language, sr.title_en, sr.title_sw)}
                  selected={false}
                  onPress={() => applySavedReply(sr)}
                />
              ))}
            </View>
          </View>
        )}

        <TextField
          value={replyBody}
          onChangeText={setReplyBody}
          placeholder={t('admin.supportInbox.replyPlaceholder')}
          multiline
          numberOfLines={3}
        />

        <View style={styles.chipsRow}>
          <Chip label={t('admin.supportInbox.nextStatusKeep')} selected={nextStatus === null} onPress={() => setNextStatus(null)} />
          <Chip label={t('admin.supportInbox.nextStatusWaitCustomer')} selected={nextStatus === 'WAITING_CUSTOMER'} onPress={() => setNextStatus('WAITING_CUSTOMER')} />
          <Chip label={t('admin.supportInbox.nextStatusWaitRestaurant')} selected={nextStatus === 'WAITING_RESTAURANT'} onPress={() => setNextStatus('WAITING_RESTAURANT')} />
          <Chip label={t('admin.supportInbox.nextStatusResolved')} selected={nextStatus === 'RESOLVED'} onPress={() => setNextStatus('RESOLVED')} />
        </View>

        <Button
          title={t('admin.supportInbox.sendReply')}
          onPress={handleSendReply}
          loading={sending}
          disabled={!replyBody.trim()}
        />
      </Card>

      {detail.previous_cases.length > 0 && (
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>
            {t('admin.supportInbox.previousCasesTitle', { count: String(detail.previous_cases.length) })}
          </Text>
          {detail.previous_cases.map((pc) => (
            <View key={pc.id} style={styles.prevRow}>
              <Icon name="info" size={16} />
              <Text style={styles.metaText}>{pc.case_number} · {pc.subject} · {t(`admin.supportInbox.status.${pc.status}`)}</Text>
            </View>
          ))}
        </Card>
      )}

      <Modal visible={revealOpen} onClose={() => setRevealOpen(false)} title={t('admin.supportInbox.revealPhoneTitle')}>
        <View style={styles.modalBody}>
          <Text style={styles.metaText}>{t('admin.supportInbox.revealPhoneBody')}</Text>
          <TextField
            value={revealReason}
            onChangeText={setRevealReason}
            placeholder={t('admin.supportInbox.revealReasonPlaceholder')}
          />
          <Button title={t('admin.supportInbox.revealPhone')} onPress={handleRevealPhone} loading={busyAction} disabled={!revealReason.trim()} />
        </View>
      </Modal>

      <Modal
        visible={actionMode !== null}
        onClose={() => setActionMode(null)}
        title={actionMode === 'REFUND' ? t('admin.supportInbox.requestRefund') : t('admin.supportInbox.cancelOrder')}
      >
        <View style={styles.modalBody}>
          {actionMode === 'REFUND' && <TextField label={t('admin.supportInbox.refundAmountPlaceholder')} value={refundAmount} onChangeText={setRefundAmount} keyboardType="numeric" />}
          <TextField label={t('admin.supportInbox.actionReasonPlaceholder')} value={actionReason} onChangeText={setActionReason} />
          <Button title={t('common.confirm')} onPress={handleOrderAction} loading={busyAction} disabled={!actionReason.trim()} />
        </View>
      </Modal>

      <ConfirmSheet visible={confirmNudge} title={t('admin.supportInbox.nudgeRestaurant')} message={t('admin.supportInbox.nudgeRestaurant')} confirmLabel={t('common.confirm')} cancelLabel={t('common.cancel')} isLoading={busyAction} onConfirm={handleNudge} onCancel={() => setConfirmNudge(false)} />
      <Toast visible={Boolean(toastState)} message={toastState?.msg || ''} type={toastState?.type || 'info'} onDismiss={() => setToastState(null)} />
      <Restaurant360Modal visible={Boolean(rest360Id)} restaurantId={rest360Id} onClose={() => setRest360Id(null)} onChanged={onRefresh} />
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1 },
    container: { gap: Spacing.md, paddingBottom: Spacing.xl },
    headerCard: { padding: Spacing.md, gap: Spacing.xs },
    sectionCard: { padding: Spacing.md, gap: Spacing.sm },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    caseNumber: { ...Typography.label, color: colors.textSecondary },
    subject: { ...Typography.heading, color: colors.textPrimary },
    sectionTitle: { ...Typography.heading, color: colors.textPrimary },
    subLabel: { ...Typography.label, color: colors.textSecondary },
    metaText: { ...Typography.caption, color: colors.textSecondary },
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.xs },
    messagesList: { gap: Spacing.sm },
    msgBubble: { padding: Spacing.sm, borderRadius: Radii.md, gap: Spacing.xs },
    msgRequester: { backgroundColor: colors.surfaceMuted },
    msgStaff: { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border },
    msgInternal: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.warning },
    msgAuthor: { ...Typography.label, color: colors.textPrimary },
    msgBody: { ...Typography.body, color: colors.textPrimary },
    msgTime: { ...Typography.caption, color: colors.textSecondary },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    savedWrap: { gap: Spacing.xs },
    prevRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    modalBody: { gap: Spacing.md },
  });
