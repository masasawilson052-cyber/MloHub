import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { NotificationEntity } from '../../types/entities';
import { AnnouncementsTab } from './notifications/AnnouncementsTab';
import { DeliveryHealthTab } from './notifications/DeliveryHealthTab';
import { translate } from '../../i18n/translate';

interface NotificationsCenterProps {
  notifications?: NotificationEntity[];
  language?: 'en' | 'sw';
}

export const NotificationsCenter: React.FC<NotificationsCenterProps> = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';
  const [tab, setTab] = useState<'ANNOUNCEMENTS' | 'HEALTH'>('ANNOUNCEMENTS');

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('adminTabNotifications')}
      </Text>
      <View style={styles.tabRow}>
        {(
          [
            { key: 'ANNOUNCEMENTS', label: translate("admin.notificationsCenter.announcements", isSw ? 'sw' : 'en') },
            { key: 'HEALTH', label: translate("admin.notificationsCenter.deliveryHealth", isSw ? 'sw' : 'en') },
          ] as const
        ).map((item) => {
          const active = tab === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setTab(item.key)}
            >
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: active ? colors.onPrimary : colors.textPrimary }}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {tab === 'ANNOUNCEMENTS' ? <AnnouncementsTab /> : <DeliveryHealthTab />}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  tabRow: { flexDirection: 'row', gap: 8 },
  tabBtn: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8 },
});
