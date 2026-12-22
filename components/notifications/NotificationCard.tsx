import { pickLocalized } from '../../i18n/translate';
import { formatDateTime } from '../../utils/format';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Notification } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { getTypeConfig, createNotificationStyles } from './notificationStyles';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

export interface NotificationCardProps {
  notification: Notification;
  onPress: (notif: Notification) => void;
  onDelete: (id: string) => void;
  onActionPress?: (notif: Notification) => void;
}

export const NotificationCard: React.FC<NotificationCardProps> = ({
  notification,
  onPress,
  onDelete,
  onActionPress,
}) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createNotificationStyles);
  const typeConfig = getTypeConfig(notification.type, colors);
  const [menuOpen, setMenuOpen] = useState(false);

  // Unified Africa/Dar_es_Salaam date/time ("Leo 14:05", "Jana 19:08", "Ijumaa 12 Des")
  const formattedTime = React.useMemo(() => {
    try {
      return formatDateTime(notification.createdAt, language);
    } catch {
      return '';
    }
  }, [notification.createdAt, language]);

  const title = pickLocalized(language, notification.titleEn, notification.titleSw || notification.titleEn);
  const message = pickLocalized(language, notification.messageEn, notification.messageSw || notification.messageEn);
  const typeLabel = pickLocalized(language, typeConfig.labelEn, typeConfig.labelSw);

  return (
    <TouchableOpacity
      style={[styles.card, !notification.isRead && styles.cardUnread]}
      onPress={() => {
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        onPress(notification);
      }}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${typeLabel}: ${title}`}
    >
      <View style={[styles.iconBox, { backgroundColor: typeConfig.bg }]}>
        <Icon name={resolveIconName(String(typeConfig.icon as any))} size={22} color={typeConfig.fg} />
      </View>

      <View style={styles.contentBox}>
        <View style={styles.cardHeader}>
          <View style={[styles.pill, { backgroundColor: typeConfig.badgeBg }]}>
            <Text style={[styles.pillText, { color: typeConfig.badgeFg }]}>{typeLabel}</Text>
          </View>
          <Text style={styles.timeText}>{formattedTime}</Text>
        </View>

        <Text style={styles.cardTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.cardMessage} numberOfLines={3}>
          {message}
        </Text>

        <View style={styles.actionRow}>
          {notification.actionType ? (
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => onActionPress?.(notification)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={translate("notifications.notification.viewDetails", language)}
            >
              <Text style={styles.actionBtnText}>
                {translate("notifications.notification.viewDetails", language)}
              </Text>
              <Icon name="chevronRight" size={14} color={colors.primary} />
            </TouchableOpacity>
          ) : (
            <View />
          )}

          {menuOpen ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => {
                  setMenuOpen(false);
                  onDelete(notification.id);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={translate('common.delete', language)}
              >
                <Text style={{ color: colors.error, fontWeight: '600' }}>
                  {translate('common.delete', language)}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => setMenuOpen(false)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={translate('common.cancel', language)}
              >
                <Icon name="close" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => setMenuOpen(true)}
              activeOpacity={0.6}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={translate('common.moreOptions', language)}
            >
              <Icon name="moreHorizontal" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {!notification.isRead && <View style={styles.dotUnread} />}
    </TouchableOpacity>
  );
};
