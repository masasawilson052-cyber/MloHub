import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { OrderRemindAndCallBar } from '../orders/OrderRemindAndCallBar';
import { formatWindowDisplay } from './trackingState';

export interface LateCardProps {
  order: Order;
  delayMinutes: number;
  delayReason: 'KITCHEN' | 'AUTO';
  onOpenLateHelp: () => void;
  onReminded: () => Promise<void> | void;
}

export const LateCard: React.FC<LateCardProps> = ({
  order,
  delayMinutes,
  delayReason,
  onOpenLateHelp,
  onReminded,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const restaurant = order.restaurantShortName || order.restaurantName || 'Restaurant';
  const { windowText, previousWindowText } = formatWindowDisplay(order, delayMinutes, true);
  const whyText =
    delayReason === 'KITCHEN'
      ? t('trackingLateWhyKitchen').replace('{restaurant}', restaurant)
      : t('trackingLateWhyAuto');

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <AlertTriangle size={18} color={colors.warning} />
        <Text style={styles.title}>
          {t('trackingLateTitle').replace('{minutes}', String(delayMinutes))}
        </Text>
      </View>

      <View style={styles.windowRow}>
        <Text style={styles.newWindow}>{windowText}</Text>
        {previousWindowText ? (
          <>
            <Text style={styles.oldWindow}>{previousWindowText}</Text>
            <Text style={styles.newLabel}>{t('trackingLateNewTime')}</Text>
          </>
        ) : null}
      </View>

      <Text style={styles.whyText}>{whyText}</Text>
      <Text style={styles.keepUpdated}>{t('trackingLateKeepUpdated')}</Text>

      <OrderRemindAndCallBar order={order} onReminded={onReminded} />

      <TouchableOpacity
        style={styles.helpLink}
        onPress={onOpenLateHelp}
        accessibilityRole="button"
      >
        <Text style={styles.helpLinkText}>{t('trackingLateGetHelp')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    title: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
      flex: 1,
    },
    windowRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    newWindow: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    oldWindow: {
      ...Typography.bodySmall,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
    },
    newLabel: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.warning,
    },
    whyText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
    },
    keepUpdated: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    helpLink: {
      paddingTop: Spacing.xs,
      alignSelf: 'flex-start',
    },
    helpLinkText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
