import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft, HelpCircle } from 'lucide-react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export interface TrackingTopBarProps {
  order: Order;
  onBack: () => void;
  onHelp: () => void;
}

export const TrackingTopBar: React.FC<TrackingTopBarProps> = ({
  order,
  onBack,
  onHelp,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const placedTime = formatDarTime(order.createdAt) || '—';
  const placedKey =
    order.fulfillmentType === 'Takeaway'
      ? 'trackingPlacedPickup'
      : order.fulfillmentType === 'Dine-In'
      ? 'trackingPlacedDineIn'
      : 'trackingPlacedDelivery';

  return (
    <View style={styles.bar}>
      <TouchableOpacity
        style={styles.backBtn}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('commonGoBack')}
      >
        <ArrowLeft size={20} color={colors.textPrimary} />
      </TouchableOpacity>

      <View style={styles.titleWrap}>
        <Text style={styles.title} numberOfLines={1}>
          {t('trackingOrderTitle').replace('{number}', order.orderNumber)}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {t(placedKey).replace('{time}', placedTime)}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.helpBtn}
        onPress={onHelp}
        accessibilityRole="button"
        accessibilityLabel={t('trackingHelpBtn')}
      >
        <HelpCircle size={16} color={colors.primary} />
        <Text style={styles.helpText}>{t('trackingHelpBtn')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
      gap: Spacing.sm,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleWrap: {
      flex: 1,
    },
    title: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    subtitle: {
      ...Typography.caption,
      color: colors.textSecondary,
      marginTop: 1,
    },
    helpBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: 999,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    helpText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.primary,
    },
  });
