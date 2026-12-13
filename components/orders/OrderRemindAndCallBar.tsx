import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { OrderRepository } from '../../repositories/orders.repository';
import {
  getReminderEligibility,
  canCallRestaurantForOrder,
} from '../../utils/orderDeclineReasons';

export interface OrderRemindAndCallBarProps {
  order: Order;
  onOpenHelp?: (order: Order) => void;
  onReminded?: () => Promise<void> | void;
}

export const OrderRemindAndCallBar: React.FC<OrderRemindAndCallBarProps> = ({
  order,
  onOpenHelp,
  onReminded,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [sendingRemind, setSendingRemind] = useState(false);

  const eligibility = getReminderEligibility(order);
  const showCall = canCallRestaurantForOrder(order);

  const handleRemind = async () => {
    if (!eligibility.canSend || sendingRemind) return;
    setSendingRemind(true);
    try {
      const res = await OrderRepository.remindRestaurant(order.id);
      showToast(
        t('remindRestaurantSent')
          .replace('{restaurant}', order.restaurantName || 'Restaurant')
          .replace('{count}', String(res.reminderCount)),
        'success'
      );
      await onReminded?.();
    } catch (err: any) {
      showToast(err?.message || t('remindRestaurantCooldown').replace('{minutes}', '5'), 'error');
    } finally {
      setSendingRemind(false);
    }
  };

  const handleCall = () => {
    if (!order.restaurantContactPhone) return;
    Linking.openURL(`tel:${order.restaurantContactPhone.replace(/[^\d+]/g, '')}`);
  };

  return (
    <View style={styles.container}>
      {eligibility.visible && (
        <View style={styles.remindBlock}>
          <TouchableOpacity
            style={[
              styles.remindBtn,
              !eligibility.canSend ? styles.remindBtnDisabled : null,
            ]}
            onPress={handleRemind}
            disabled={!eligibility.canSend || sendingRemind}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            {sendingRemind ? (
              <ActivityIndicator size="small" color={colors.warning} />
            ) : (
              <Ionicons
                name="notifications-outline"
                size={18}
                color={eligibility.canSend ? colors.warning : colors.textMuted}
              />
            )}
            <Text
              style={[
                styles.remindBtnText,
                !eligibility.canSend ? styles.remindBtnTextDisabled : null,
              ]}
            >
              {sendingRemind ? t('remindRestaurantSending') : t('remindRestaurantBtn')}
              {eligibility.count > 0 ? ` (${eligibility.count}/3)` : ''}
            </Text>
          </TouchableOpacity>
          {!eligibility.canSend && eligibility.reason === 'COOLDOWN' && (
            <Text style={styles.remindNote}>
              {t('remindRestaurantCooldown').replace('{minutes}', String(eligibility.cooldownMinutes || 5))}
            </Text>
          )}
          {!eligibility.canSend && eligibility.reason === 'LIMIT_REACHED' && (
            <Text style={styles.remindNote}>{t('remindRestaurantLimitReached')}</Text>
          )}
        </View>
      )}

      {(showCall || onOpenHelp) && (
        <View style={styles.actionRow}>
          {showCall && (
            <TouchableOpacity
              style={styles.callBtn}
              onPress={handleCall}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Ionicons name="call-outline" size={17} color={colors.onPrimary} />
              <Text style={styles.callBtnText}>{t('callRestaurantBtn')}</Text>
            </TouchableOpacity>
          )}

          {onOpenHelp && (
            <TouchableOpacity
              style={styles.helpBtn}
              onPress={() => onOpenHelp(order)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Ionicons name="help-buoy-outline" size={17} color={colors.primary} />
              <Text style={styles.helpBtnText}>{t('trackingGetHelp')}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: Spacing.sm, marginTop: Spacing.sm },
    remindBlock: { gap: 4 },
    remindBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.md,
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
    },
    remindBtnDisabled: {
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.border,
    },
    remindBtnText: { ...Typography.body, fontWeight: '700', color: colors.text },
    remindBtnTextDisabled: { color: colors.textMuted },
    remindNote: { ...Typography.caption, color: colors.textMuted, textAlign: 'center' },
    actionRow: { flexDirection: 'row', gap: Spacing.sm },
    callBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.success,
    },
    callBtnText: { ...Typography.body, fontWeight: '700', color: colors.onPrimary },
    helpBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    helpBtnText: { ...Typography.body, fontWeight: '700', color: colors.primary },
  });
