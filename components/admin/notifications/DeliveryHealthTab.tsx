import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { NotificationEventOutbox } from '../../../types/domain';
import { NotificationOutboxRepository } from '../../../repositories/notificationOutbox.repository';
import { translate } from '../../../i18n/translate';

export const DeliveryHealthTab: React.FC = () => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [events, setEvents] = useState<NotificationEventOutbox[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(await NotificationOutboxRepository.listDeliveryHealthEvents(50));
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <ActivityIndicator style={{ marginVertical: 24 }} color={colors.primary} />;
  }

  return (
    <View style={styles.wrap}>
      <TouchableOpacity style={[styles.refreshBtn, { borderColor: colors.border, backgroundColor: colors.card }]} onPress={load}>
        <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: Typography.bodySmall.fontSize }}>{t('adminRefresh')}</Text>
      </TouchableOpacity>
      {events.length === 0 ? (
        <Text style={{ color: colors.textSecondary, textAlign: 'center', padding: 20 }}>
          {translate("admin.deliveryHealth.noOutboxDeliveryEvents", isSw ? 'sw' : 'en')}
        </Text>
      ) : (
        events.map((ev) => (
          <View key={ev.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <Text style={{ color: colors.textPrimary, fontWeight: '800', fontSize: Typography.bodySmall.fontSize }}>{ev.eventType}</Text>
              <Text style={{ color: ev.processingStatus === 'DEAD_LETTER' || ev.processingStatus === 'FAILED' ? colors.danger : colors.success, fontWeight: '800', fontSize: Typography.caption.fontSize }}>
                {ev.processingStatus}
              </Text>
            </View>
            {ev.lastError ? <Text style={{ color: colors.danger, fontSize: Typography.caption.fontSize }}>{ev.lastError}</Text> : null}
            <Text style={{ color: colors.textTertiary, fontSize: Typography.caption.fontSize }}>
              {formatDateTime(ev.createdAt, 'en')}
            </Text>
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  refreshBtn: { alignSelf: 'flex-end', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
