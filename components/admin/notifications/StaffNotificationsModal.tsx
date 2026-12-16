import React, { useEffect, useState, useCallback } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, Switch, ActivityIndicator } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { Card } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Banner } from '../../ui/Banner';
import { formatDateTime, pickLocalized } from '../../../utils/format';
import {
  fetchStaffAlerts,
  markAllStaffAlertsRead,
  fetchMyStaffNotificationPreferences,
  updateMyStaffNotificationPreference,
  fetchAdminDailyDigest,
  StaffAlertItem,
  StaffNotificationPref,
} from '../../../repositories/adminScaleAlerts.repository';

interface StaffNotificationsModalProps {
  visible: boolean;
  onClose: () => void;
  onUnreadCountChange?: (count: number) => void;
}

export const StaffNotificationsModal: React.FC<StaffNotificationsModalProps> = ({
  visible,
  onClose,
  onUnreadCountChange,
}) => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const styles = useThemedStyles(createStyles);

  const [tab, setTab] = useState<'ALERTS' | 'PREFS'>('ALERTS');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<StaffAlertItem[]>([]);
  const [prefs, setPrefs] = useState<StaffNotificationPref[]>([]);
  const [digest, setDigest] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError(null);
    try {
      const [alertRows, prefRows, digestData] = await Promise.all([
        fetchStaffAlerts(user.id, 30),
        fetchMyStaffNotificationPreferences(),
        fetchAdminDailyDigest().catch(() => null),
      ]);
      setAlerts(alertRows);
      setPrefs(prefRows);
      setDigest(digestData);
      onUnreadCountChange?.(alertRows.filter((a) => !a.is_read).length);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [user?.id, t, onUnreadCountChange]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const handleMarkAllRead = async () => {
    if (!user?.id) return;
    try {
      await markAllStaffAlertsRead(user.id);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    }
  };

  const handleTogglePref = async (eventType: string, inApp: boolean, push: boolean) => {
    setError(null);
    try {
      await updateMyStaffNotificationPreference(eventType, inApp, push);
      setPrefs((prev) =>
        prev.map((p) => (p.event_type === eventType ? { ...p, in_app_enabled: inApp, push_enabled: push } : p)),
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('admin.staffAlerts.title')}</Text>
            <IconButton icon={<Icon name="close" size={20} />} onPress={onClose} accessibilityLabel={t('common.close')} />
          </View>

          <View style={styles.tabRow}>
            <Button
              title={t('admin.staffAlerts.title')}
              variant={tab === 'ALERTS' ? 'primary' : 'secondary'}
              size="sm"
              onPress={() => setTab('ALERTS')}
            />
            <Button
              title={t('admin.staffAlerts.preferencesTitle')}
              variant={tab === 'PREFS' ? 'primary' : 'secondary'}
              size="sm"
              onPress={() => setTab('PREFS')}
            />
          </View>

          {error ? <Banner variant="error" message={error} /> : null}

          {loading ? (
            <ActivityIndicator size="large" />
          ) : tab === 'ALERTS' ? (
            <ScrollView contentContainerStyle={styles.scroll}>
              {digest ? (
                <Card style={styles.card}>
                  <Text style={styles.sectionTitle}>{t('admin.staffAlerts.digestTitle')}</Text>
                  <Text style={styles.meta}>
                    {t('admin.staffAlerts.digestSummary', {
                      orders: String(digest.orders_count ?? 0),
                      missed: String(digest.missed_count ?? 0),
                      opened: String(digest.cases_opened ?? 0),
                      resolved: String(digest.cases_resolved ?? 0),
                      breaches: String(digest.sla_breaches ?? 0),
                    })}
                  </Text>
                </Card>
              ) : null}

              <View style={styles.rightRow}>
                <Button title={t('admin.staffAlerts.markAllRead')} variant="tertiary" size="sm" onPress={handleMarkAllRead} />
              </View>

              {alerts.length === 0 ? (
                <Card style={styles.card}>
                  <Text style={styles.meta}>{t('admin.staffAlerts.empty')}</Text>
                </Card>
              ) : (
                alerts.map((a) => (
                  <Card key={a.id} style={styles.card}>
                    <Text style={styles.itemTitle}>{pickLocalized(language, a.title_en, a.title_sw)}</Text>
                    <Text style={styles.body}>{pickLocalized(language, a.message_en, a.message_sw)}</Text>
                    <Text style={styles.meta}>{formatDateTime(a.created_at, language)}</Text>
                  </Card>
                ))
              )}
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={styles.scroll}>
              {prefs.map((p) => (
                <Card key={p.event_type} style={styles.card}>
                  <Text style={styles.itemTitle}>{t(`admin.staffAlerts.event.${p.event_type}`)}</Text>
                  <View style={styles.prefRow}>
                    <Text style={styles.meta}>{t('admin.staffAlerts.inApp')}</Text>
                    <Switch
                      value={p.in_app_enabled}
                      onValueChange={(val) => void handleTogglePref(p.event_type, val, p.push_enabled)}
                    />
                  </View>
                  <View style={styles.prefRow}>
                    <Text style={styles.meta}>{t('admin.staffAlerts.push')}</Text>
                    <Switch
                      value={p.push_enabled}
                      onValueChange={(val) => void handleTogglePref(p.event_type, p.in_app_enabled, val)}
                    />
                  </View>
                </Card>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
    sheet: { backgroundColor: colors.background, borderRadius: 16, maxHeight: '90%', padding: 16, gap: 12 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { color: colors.textPrimary, fontSize: Typography.title.fontSize, fontWeight: '700' },
    tabRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    scroll: { gap: 10, paddingBottom: 20 },
    card: { padding: 12, gap: 6 },
    sectionTitle: { color: colors.textPrimary, fontSize: Typography.heading.fontSize, fontWeight: '700' },
    itemTitle: { color: colors.textPrimary, fontSize: Typography.body.fontSize, fontWeight: '700' },
    body: { color: colors.textPrimary, fontSize: Typography.body.fontSize },
    meta: { color: colors.textSecondary, fontSize: Typography.caption.fontSize },
    rightRow: { flexDirection: 'row', justifyContent: 'flex-end' },
    prefRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  });
