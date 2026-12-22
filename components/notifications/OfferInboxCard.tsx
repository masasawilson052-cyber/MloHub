import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Tag } from 'lucide-react-native';
import type { Notification } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export interface OfferInboxCardProps {
  notification: Notification;
  onUseOffer: (_notif: Notification) => void;
}

export const OfferInboxCard: React.FC<OfferInboxCardProps> = ({
  notification,
  onUseOffer,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const isSw = language === 'sw';

  const title = isSw ? notification.titleSw : notification.titleEn;
  const endsIso = notification.data?.endsAt ?? notification.data?.ends_at;
  const endsText = endsIso ? formatDarTime(String(endsIso)) : '';

  return (
    <View style={styles.card}>
      <View style={styles.iconCircle}>
        <Tag size={18} color={colors.primary} />
      </View>

      <View style={styles.body}>
        <Text style={styles.title}>{title}</Text>
        {notification.restaurantName ? (
          <Text style={styles.restaurant}>{notification.restaurantName}</Text>
        ) : null}
        {endsText ? (
          <Text style={styles.endsText}>
            {t('notifOffersEndsAt').replace('{time}', endsText)}
          </Text>
        ) : null}
      </View>

      <TouchableOpacity
        style={styles.useBtn}
        onPress={() => onUseOffer(notification)}
        accessibilityRole="button"
      >
        <Text style={styles.useBtnText}>{t('notifOffersUseBtn')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
    },
    iconCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      gap: 2,
    },
    title: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    restaurant: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    endsText: {
      ...Typography.caption,
      color: colors.warning,
      fontWeight: '700',
    },
    useBtn: {
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.pill,
    },
    useBtnText: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
