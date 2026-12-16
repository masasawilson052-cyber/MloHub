import React, { useEffect, useState, useCallback } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { Card } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { TextField } from '../../ui/TextField';
import { StatusBadge } from '../../ui/StatusBadge';
import { Banner } from '../../ui/Banner';
import { formatMoney, formatDateTime } from '../../../utils/format';
import {
  fetchCustomer360,
  revealCustomer360Pii,
  suspendCustomerSecure,
  blockCustomerCashSecure,
  add360InternalNote,
  Customer360Data,
} from '../../../repositories/admin360Moderation.repository';

interface Customer360ModalProps {
  visible: boolean;
  userId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}

export const Customer360Modal: React.FC<Customer360ModalProps> = ({ visible, userId, onClose, onChanged }) => {
  const { t, language } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Customer360Data | null>(null);
  const [pii, setPii] = useState<{ phone: string | null; email: string | null } | null>(null);
  const [revealReason, setRevealReason] = useState('');
  const [noteInput, setNoteInput] = useState('');

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    setPii(null);
    try {
      const res = await fetchCustomer360(userId);
      setData(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [userId, t]);

  useEffect(() => {
    if (visible && userId) void load();
  }, [visible, userId, load]);

  const handleRevealPii = async () => {
    if (!userId || revealReason.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const res = await revealCustomer360Pii(userId, revealReason.trim());
      setPii({ phone: res.phone, email: res.email });
      setRevealReason('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSuspend = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      const shouldSuspend = data.profile.status !== 'SUSPENDED';
      await suspendCustomerSecure(data.profile.id, shouldSuspend, 'Admin 360 action');
      await load();
      onChanged?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCashBlock = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      const isBlocked = Boolean(data.profile.cash_blocked_until && new Date(data.profile.cash_blocked_until) > new Date());
      await blockCustomerCashSecure(data.profile.id, isBlocked ? 0 : 30, 'Admin 360 cash review');
      await load();
      onChanged?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async () => {
    if (!data || noteInput.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await add360InternalNote('CUSTOMER', data.profile.id, noteInput.trim());
      setNoteInput('');
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const isCashBlocked = Boolean(
    data?.profile.cash_blocked_until && new Date(data.profile.cash_blocked_until) > new Date(),
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('admin.three60.customer.title')}</Text>
            <IconButton icon={<Icon name="close" size={20} />} onPress={onClose} accessibilityLabel={t('common.close')} />
          </View>

          {error ? <Banner variant="error" message={error} /> : null}

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" />
            </View>
          ) : data ? (
            <ScrollView contentContainerStyle={styles.content}>
              <Card style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>{data.profile.full_name || data.profile.id}</Text>
                  <StatusBadge
                    label={data.profile.status}
                    tone={data.profile.status === 'SUSPENDED' ? 'danger' : 'success'}
                  />
                </View>
                <Text style={styles.meta}>
                  {pii ? `${pii.phone ?? '-'} · ${pii.email ?? '-'}` : `${data.profile.masked_phone ?? '-'} · ${data.profile.masked_email ?? '-'}`}
                </Text>
                <Text style={styles.hint}>{t('admin.three60.customer.maskedHint')}</Text>
                <Text style={styles.meta}>
                  {t('admin.three60.customer.devicesCount', { count: data.devices_count })}
                </Text>
                {isCashBlocked && data.profile.cash_blocked_until ? (
                  <Text style={styles.warnText}>
                    {t('admin.three60.customer.cashBlockedUntil', {
                      date: formatDateTime(data.profile.cash_blocked_until, language),
                    })}
                  </Text>
                ) : null}

                {!pii ? (
                  <View style={styles.inlineAction}>
                    <TextField
                      value={revealReason}
                      onChangeText={setRevealReason}
                      placeholder={t('admin.three60.customer.revealReasonPlaceholder')}
                    />
                    <Button
                      title={t('admin.three60.customer.revealPii')}
                      variant="secondary"
                      disabled={busy || revealReason.trim().length < 5}
                      onPress={handleRevealPii}
                    />
                  </View>
                ) : null}

                <View style={styles.actionRow}>
                  <Button
                    title={
                      data.profile.status === 'SUSPENDED'
                        ? t('admin.three60.customer.reactivate')
                        : t('admin.three60.customer.suspend')
                    }
                    variant={data.profile.status === 'SUSPENDED' ? 'primary' : 'destructive'}
                    disabled={busy}
                    onPress={handleToggleSuspend}
                  />
                  <Button
                    title={isCashBlocked ? t('admin.three60.customer.unblockCash') : t('admin.three60.customer.blockCash')}
                    variant="secondary"
                    disabled={busy}
                    onPress={handleToggleCashBlock}
                  />
                </View>
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.customer.orders')} ({data.orders.length})</Text>
                {data.orders.slice(0, 8).map((o) => (
                  <View key={o.id} style={styles.listItem}>
                    <Text style={styles.itemTitle}>#{o.order_number} · {o.restaurant_name || o.restaurant_id}</Text>
                    <Text style={styles.meta}>
                      {o.status} · {formatMoney(o.total_tzs)} · {formatDateTime(o.created_at, language)}
                    </Text>
                  </View>
                ))}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>
                  {t('admin.three60.customer.refunds')} ({data.refunds.length}) · {t('admin.three60.customer.cashIncidents')} ({data.cash_incidents.length})
                </Text>
                {data.refunds.slice(0, 5).map((r) => (
                  <View key={r.id} style={styles.listItem}>
                    <Text style={styles.itemTitle}>{r.reason_code} · {formatMoney(r.requested_amount_tzs)}</Text>
                    <Text style={styles.meta}>{r.status} · {formatDateTime(r.requested_at, language)}</Text>
                  </View>
                ))}
                {data.cash_incidents.slice(0, 5).map((c) => (
                  <View key={c.id} style={styles.listItem}>
                    <Text style={styles.itemTitle}>{c.reason_code} · {c.order_id}</Text>
                    <Text style={styles.meta}>{formatDateTime(c.reported_at, language)}</Text>
                  </View>
                ))}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.customer.cases')} ({data.support_cases.length})</Text>
                {data.support_cases.slice(0, 5).map((sc) => (
                  <View key={sc.id} style={styles.listItem}>
                    <Text style={styles.itemTitle}>{sc.case_number} · {sc.subject}</Text>
                    <Text style={styles.meta}>{sc.status} · {formatDateTime(sc.created_at, language)}</Text>
                  </View>
                ))}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.customer.notifications')}</Text>
                {(data.notification_preferences || []).map((np) => (
                  <View key={`${np.channel}:${np.category}`} style={styles.listItem}>
                    <Text style={styles.itemTitle}>
                      {np.channel} · {np.category}: {np.enabled ? 'ON' : 'OFF'}
                      {np.quiet_hours_enabled ? ` · Quiet ${np.quiet_hours_start || ''}-${np.quiet_hours_end || ''}` : ''}
                    </Text>
                  </View>
                ))}
                {(data.marketing_consents || []).map((mc) => (
                  <View key={`mc:${mc.channel}`} style={styles.listItem}>
                    <Text style={styles.itemTitle}>
                      {`${mc.channel} · ${mc.consented ? 'CONSENTED' : 'OFF'} (${mc.consent_policy_version})`}
                    </Text>
                  </View>
                ))}
                <Text style={[styles.sectionTitle, { marginTop: 10 }]}>
                  {t('admin.three60.customer.deliveries')} ({(data.notification_deliveries || []).length})
                </Text>
                {(data.notification_deliveries || []).length === 0 ? (
                  <Text style={styles.meta}>{t('admin.three60.customer.noDeliveries')}</Text>
                ) : (
                  (data.notification_deliveries || []).slice(0, 10).map((del) => (
                    <View key={del.id} style={styles.listItem}>
                      <Text style={styles.itemTitle}>
                        {del.channel} · {del.status}{del.reason ? ` · ${del.reason}` : ''}
                      </Text>
                      <Text style={styles.meta}>{formatDateTime(del.created_at, language)}</Text>
                    </View>
                  ))
                )}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.notes.title')}</Text>
                <Text style={styles.hint}>{t('admin.three60.notes.subtitle')}</Text>
                <TextField
                  value={noteInput}
                  onChangeText={setNoteInput}
                  placeholder={t('admin.three60.notes.placeholder')}
                />
                <Button
                  title={t('admin.three60.notes.add')}
                  disabled={busy || noteInput.trim().length < 2}
                  onPress={handleAddNote}
                />
                {data.internal_notes.length === 0 ? (
                  <Text style={styles.meta}>{t('admin.three60.notes.empty')}</Text>
                ) : (
                  data.internal_notes.map((n) => (
                    <View key={n.id} style={styles.listItem}>
                      <Text style={styles.itemTitle}>{n.note}</Text>
                      <Text style={styles.meta}>{n.author_name} · {formatDateTime(n.created_at, language)}</Text>
                    </View>
                  ))
                )}
              </Card>
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
    sheet: { backgroundColor: colors.background, borderRadius: 16, maxHeight: '92%', padding: 16, gap: 12 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { color: colors.textPrimary, fontSize: Typography.title.fontSize, fontWeight: '700' },
    center: { padding: 32, alignItems: 'center' },
    content: { gap: 12, paddingBottom: 24 },
    card: { padding: 14, gap: 8 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    sectionTitle: { color: colors.textPrimary, fontSize: Typography.heading.fontSize, fontWeight: '700' },
    itemTitle: { color: colors.textPrimary, fontSize: Typography.body.fontSize, fontWeight: '600' },
    meta: { color: colors.textSecondary, fontSize: Typography.caption.fontSize },
    hint: { color: colors.textMuted, fontSize: Typography.caption.fontSize },
    warnText: { color: colors.danger, fontSize: Typography.caption.fontSize, fontWeight: '600' },
    inlineAction: { gap: 8, marginTop: 4 },
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
    listItem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 6, gap: 2 },
  });
