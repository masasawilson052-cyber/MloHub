import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { NotificationOrderGroup } from './groupNotificationsByOrder';

export interface OrderGroupCardProps {
  group: NotificationOrderGroup;
  onPress: (_group: NotificationOrderGroup) => void;
}

export const OrderGroupCard: React.FC<OrderGroupCardProps> = ({ group, onPress }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const isSw = language === 'sw';

  const latestTitle = isSw ? group.latest.titleSw : group.latest.titleEn;
  const latestMsg = isSw ? group.latest.messageSw : group.latest.messageEn;
  const latestTime = formatDarTime(group.latest.createdAt);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(group)}
      accessibilityRole="button"
    >
      <View style={styles.topRow}>
        <View style={styles.nameRow}>
          {group.hasUnread ? <View style={styles.unreadDot} /> : null}
          <Text style={styles.restaurant} numberOfLines={1}>
            {`${group.restaurantName} · #${group.orderNumber}`}
          </Text>
        </View>
        {latestTime ? <Text style={styles.timeText}>{latestTime}</Text> : null}
      </View>

      <Text style={styles.latestTitle} numberOfLines={2}>
        {latestTitle}
      </Text>
      {latestMsg ? (
        <Text style={styles.latestMsg} numberOfLines={2}>
          {latestMsg}
        </Text>
      ) : null}

      {group.older.length > 0 ? (
        <View style={styles.olderList}>
          {group.older.slice(0, 3).map((oldItem) => (
            <View key={oldItem.id} style={styles.olderRow}>
              <Text style={styles.olderTitle} numberOfLines={1}>
                {isSw ? oldItem.titleSw : oldItem.titleEn}
              </Text>
              <Text style={styles.olderTime}>{formatDarTime(oldItem.createdAt)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: 4,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      flex: 1,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    restaurant: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
      flex: 1,
    },
    timeText: {
      ...Typography.caption,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    latestTitle: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    latestMsg: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    olderList: {
      marginTop: Spacing.xs,
      paddingTop: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 3,
    },
    olderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    olderTitle: {
      ...Typography.caption,
      color: colors.textMuted,
      flex: 1,
    },
    olderTime: {
      ...Typography.caption,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
  });
