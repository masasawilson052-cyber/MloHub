import React, { useEffect, useState, useCallback } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, ActivityIndicator, Linking } from 'react-native';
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
  fetchRestaurant360,
  getRestaurantDocumentSignedUrl,
  suspendRestaurantSecure,
  reactivateRestaurantSecure,
  add360InternalNote,
  Restaurant360Data,
} from '../../../repositories/admin360Moderation.repository';

interface Restaurant360ModalProps {
  visible: boolean;
  restaurantId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}

export const Restaurant360Modal: React.FC<Restaurant360ModalProps> = ({
  visible,
  restaurantId,
  onClose,
  onChanged,
}) => {
  const { t, language } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Restaurant360Data | null>(null);
  const [noteInput, setNoteInput] = useState('');

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRestaurant360(restaurantId);
      setData(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [restaurantId, t]);

  useEffect(() => {
    if (visible && restaurantId) void load();
  }, [visible, restaurantId, load]);

  const handleToggleSuspend = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      if (data.restaurant.is_active) {
        await suspendRestaurantSecure(data.restaurant.id, 'Admin 360 suspension');
      } else {
        await reactivateRestaurantSecure(data.restaurant.id, 'Admin 360 reactivation');
      }
      await load();
      onChanged?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenDoc = async (docSource: 'VERIFICATION' | 'STORE_EVIDENCE', docId: string) => {
    setBusy(true);
    setError(null);
    try {
      const url = await getRestaurantDocumentSignedUrl(docSource, docId, 'Admin 360 verification check');
      await Linking.openURL(url);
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
      await add360InternalNote('RESTAURANT', data.restaurant.id, noteInput.trim());
      setNoteInput('');
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('admin.three60.restaurant.title')}</Text>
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
                  <Text style={styles.sectionTitle}>{data.restaurant.name}</Text>
                  <StatusBadge
                    label={data.restaurant.is_active ? data.restaurant.verification_status : 'SUSPENDED'}
                    tone={data.restaurant.is_active ? 'success' : 'danger'}
                  />
                </View>
                <Text style={styles.meta}>
                  {t('admin.three60.restaurant.health')}: {Number(data.rating.average_rating).toFixed(1)} ({data.rating.verified_review_count})
                </Text>
                <Text style={styles.meta}>
                  {t('admin.three60.restaurant.declineRate', {
                    rate: data.order_stats.decline_rate_pct,
                    cancelled: data.order_stats.cancelled_orders_30d,
                    total: data.order_stats.total_orders_30d,
                  })}
                </Text>
                <View style={styles.actionRow}>
                  <Button
                    title={
                      data.restaurant.is_active
                        ? t('admin.three60.restaurant.suspend')
                        : t('admin.three60.restaurant.reactivate')
                    }
                    variant={data.restaurant.is_active ? 'destructive' : 'primary'}
                    disabled={busy}
                    onPress={handleToggleSuspend}
                  />
                </View>
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.restaurant.finance')}</Text>
                {data.can_view_finance && data.finance ? (
                  <>
                    <Text style={styles.meta}>
                      {formatMoney(Number((data.finance.balance as Record<string, unknown>).available_to_pay_tzs ?? 0))}
                    </Text>
                    {data.finance.invoices.slice(0, 5).map((inv) => (
                      <View key={inv.id} style={styles.listItem}>
                        <Text style={styles.itemTitle}>{inv.invoice_number} · {inv.status}</Text>
                        <Text style={styles.meta}>{formatMoney(inv.balance_due_tzs)}</Text>
                      </View>
                    ))}
                  </>
                ) : (
                  <Text style={styles.meta}>{t('admin.three60.restaurant.financeRestricted')}</Text>
                )}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>{t('admin.three60.restaurant.documents')} ({data.documents.length})</Text>
                {data.documents.map((doc) => (
                  <View key={`${doc.doc_source}-${doc.doc_id}`} style={styles.listItem}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.itemTitle}>{doc.doc_type} · {doc.status}</Text>
                      <Button
                        title={t('admin.three60.restaurant.openDocument')}
                        variant="tertiary"
                        disabled={busy}
                        onPress={() => handleOpenDoc(doc.doc_source, doc.doc_id)}
                      />
                    </View>
                  </View>
                ))}
              </Card>

              <Card style={styles.card}>
                <Text style={styles.sectionTitle}>
                  {t('admin.three60.restaurant.staff')} ({data.staff.length}) · {t('admin.three60.restaurant.devices')} ({data.online_devices.length})
                </Text>
                {data.staff.map((m) => (
                  <View key={m.user_id} style={styles.listItem}>
                    <Text style={styles.itemTitle}>{m.full_name} · {m.role}</Text>
                    <Text style={styles.meta}>{m.status}</Text>
                  </View>
                ))}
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
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
    listItem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 6, gap: 2 },
  });
