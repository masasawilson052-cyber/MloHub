import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Notification } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { getTypeConfig, createNotificationStyles } from './notificationStyles';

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
  const styles = createNotificationStyles(colors);
  const typeConfig = getTypeConfig(notification.type, colors);

  // Time formatter
  const formattedTime = React.useMemo(() => {
    try {
      const d = new Date(notification.createdAt);
      return d.toLocaleTimeString('en-GB', {
        timeZone: 'Africa/Dar_es_Salaam',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    } catch {
      return '';
    }
  }, [notification.createdAt]);

  const title = language === 'sw' ? notification.titleSw || notification.titleEn : notification.titleEn;
  const message = language === 'sw' ? notification.messageSw || notification.messageEn : notification.messageEn;
  const typeLabel = language === 'sw' ? typeConfig.labelSw : typeConfig.labelEn;

  return (
    <TouchableOpacity
      style={[styles.card, !notification.isRead && styles.cardUnread]}
      onPress={() => onPress(notification)}
      activeOpacity={0.8}
    >
      <View style={[styles.iconBox, { backgroundColor: typeConfig.bg }]}>
        <Ionicons name={typeConfig.icon as any} size={22} color={typeConfig.fg} />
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
            >
              <Text style={styles.actionBtnText}>
                {language === 'sw' ? 'Tazama Zaidi' : 'View Details'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={colors.primary} />
            </TouchableOpacity>
          ) : (
            <View />
          )}

          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => onDelete(notification.id)}
            activeOpacity={0.6}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      {!notification.isRead && <View style={styles.dotUnread} />}
    </TouchableOpacity>
  );
};
