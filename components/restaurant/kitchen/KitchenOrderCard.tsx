import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order, OrderStatus } from '../../../types/domain';
import { getHonestKitchenTimer, getReadyUnlockRemainingSeconds } from '../../../utils/kitchenTimers';
import { formatAlertDurationMmSs } from '../../../hooks/useNewOrderAlert';
import { OrderAcceptCountdown } from '../alerts/OrderAcceptCountdown';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { OrderRepository } from '../../../repositories/orders.repository';
import { REMINDER_QUICK_REPLY_CODES, ReminderQuickReplyCode } from '../../../utils/orderDeclineReasons';
import { kitchenCardStyles as styles } from './kitchenBoardStyles';
import { translate } from '../../../i18n/translate';
import { formatDropoffPreferenceLabel, formatUtensilsLabel } from '../../../utils/arrivalWindow';
import { OrderActionBar } from '../orders/OrderActionBar';
import { RestaurantRole } from '../../../types/auth';

export interface KitchenOrderCardProps {
  order: Order;
  currentTime: number;
  language: 'en' | 'sw';
  usualPrepMinutes?: number;
  busyDelayMinutes?: number;
  kitchenStaffCanAccept?: boolean;
  userRole?: RestaurantRole;
  isPending?: boolean;
  errorMessage?: string;
  onAcceptOrder?: (orderId: string, prepMinutes: number) => Promise<void>;
  onRequestReject?: (order: Order) => void;
  onAdvanceStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void>;
  onPrintTicket: (order: Order) => void;
}

export const KitchenOrderCard: React.FC<KitchenOrderCardProps> = ({
  order,
  currentTime,
  language,
  usualPrepMinutes = 20,
  busyDelayMinutes = 0,
  kitchenStaffCanAccept = true,
  userRole,
  isPending = false,
  errorMessage,
  onAcceptOrder,
  onRequestReject,
  onAdvanceStatus,
  onDelayOrder,
  onPrintTicket,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';
  const [replyingCode, setReplyingCode] = React.useState<ReminderQuickReplyCode | null>(null);

  const handleQuickReply = async (code: ReminderQuickReplyCode) => {
    if (replyingCode) return;
    setReplyingCode(code);
    try {
      await OrderRepository.replyToOrderReminder(order.id, code);
      showToast(t('kitchenReplySent'), 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not send reply', 'error');
    } finally {
      setReplyingCode(null);
    }
  };

  const timer = getHonestKitchenTimer(order, currentTime);
  const isLate = timer.category === 'LATE';
  const isAttention = timer.category === 'ATTENTION';
  const timerColor = isLate ? colors.danger : isAttention ? colors.warning : colors.success;
  const timerBg = isLate ? colors.dangerSoft : isAttention ? colors.warningSoft : colors.successSoft;

  const readyLockRemaining = getReadyUnlockRemainingSeconds(order.acceptedAt, currentTime);
  const isReadyLocked = order.status === 'PREPARING' && readyLockRemaining > 0;

  const typeBadgeText =
    order.fulfillmentType === 'Delivery'
      ? translate("restaurant.kitchenOrder.delivery", isSw ? 'sw' : 'en')
      : order.fulfillmentType === 'Takeaway'
      ? translate("restaurant.kitchenOrder.takeaway", isSw ? 'sw' : 'en')
      : translate("restaurant.kitchenOrder.dineIn", isSw ? 'sw' : 'en');

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: isLate && order.status !== 'PENDING' ? colors.danger : colors.border,
          borderWidth: isLate && order.status !== 'PENDING' ? 2.5 : 1.5,
        },
      ]}
      testID={`kitchen-card-${order.id}`}
    >
      <View style={styles.header}>
        <View style={styles.titleCluster}>
          <Text style={[styles.orderNumber, { color: colors.textPrimary }]}>#{order.orderNumber}</Text>
          <View style={[styles.typeBadge, { backgroundColor: colors.surfaceInteractive }]}>
            <Text style={[styles.typeBadgeText, { color: colors.textPrimary }]}>{typeBadgeText}</Text>
          </View>
        </View>

        {order.status === 'PENDING' ? (
          <OrderAcceptCountdown acceptByAt={order.acceptByAt} language={language} />
        ) : (
          <View style={[styles.timerPill, { backgroundColor: timerBg }]} testID="kitchen-honest-timer">
            <Ionicons name="time-outline" size={16} color={timerColor} />
            <Text style={[styles.timerText, { color: timerColor }]}>
              {isLate ? (translate("restaurant.kitchenOrder.late", isSw ? 'sw' : 'en')) : isAttention ? (translate("restaurant.kitchenOrder.due", isSw ? 'sw' : 'en')) : ''}
              {timer.formattedCountdown}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.itemsList}>
        {(order.items || []).map((item, idx) => {
          const mods = Array.isArray((item as any).selectedModifiers)
            ? (item as any).selectedModifiers
            : Array.isArray((item as any).selected_modifiers)
            ? (item as any).selected_modifiers
            : [];
          return (
            <View key={item.id || idx} style={styles.itemBlock}>
              <View style={styles.itemRow}>
                <View style={[styles.qtyBox, { backgroundColor: colors.primary }]}>
                  <Text style={styles.qtyText}>{item.quantity}</Text>
                </View>
                <Text style={[styles.itemName, { color: colors.textPrimary }]}>{item.itemNameSnapshot}</Text>
              </View>
              {mods.map((mod: any, mIdx: number) => {
                const label = mod.option_name || mod.optionName || mod.name || '';
                const grp = mod.group_name || mod.groupName || '';
                if (!label) return null;
                return (
                  <Text key={mod.option_id || mod.optionId || mIdx} style={[styles.modText, { color: colors.textSecondary }]}>
                    + {grp ? `${grp}: ` : ''}{label}
                  </Text>
                );
              })}
              {item.specialNotes ? <Text style={[styles.itemNote, { color: colors.warning }]}>! {item.specialNotes}</Text> : null}
            </View>
          );
        })}
      </View>

      {order.specialInstructions ? (
        <View style={[styles.notesBox, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
          <Ionicons name="warning-outline" size={18} color={colors.warning} />
          <Text style={styles.notesText}>{order.specialInstructions}</Text>
        </View>
      ) : null}

      {order.dropoffPreference ? (
        <Text style={styles.notesText}>{formatDropoffPreferenceLabel(order.dropoffPreference, language)}</Text>
      ) : null}
      {order.wantsUtensils ? (
        <Text style={styles.notesText}>{formatUtensilsLabel(order.wantsUtensils, language)}</Text>
      ) : null}

      {order.delayedAt && order.delayMinutes ? (
        <Text style={[styles.delayedTag, { color: colors.warning }]}>
          {translate("restaurant.kitchenOrder.delayedMCustomerNotified", isSw ? 'sw' : 'en', { v0: order.delayMinutes })}
        </Text>
      ) : null}

      {(order.reminderCount || 0) > 0 && (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: 8, padding: 8, gap: 6, marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="notifications" size={16} color={colors.warning} />
            <Text style={{ fontWeight: '700', fontSize: Typography.bodySmall.fontSize, color: colors.text }}>
              {t('kitchenRemindedBadge').replace('{count}', String(order.reminderCount))}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {REMINDER_QUICK_REPLY_CODES.map((code) => {
              const labelKey =
                code === 'COOKING_5_MIN'
                  ? 'kitchenReplyCooking5m'
                  : code === 'READY_COMING_NOW'
                  ? 'kitchenReplyReadyNow'
                  : 'kitchenReplySmallDelay';
              return (
                <TouchableOpacity
                  key={code}
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.warning,
                    borderRadius: 6,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                  }}
                  disabled={Boolean(replyingCode)}
                  onPress={() => handleQuickReply(code)}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.text }}>
                    {t(labelKey)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      <View style={styles.utilityRow}>
        <TouchableOpacity
          style={[styles.utilBtn, { backgroundColor: colors.surfaceInteractive, borderColor: colors.border }]}
          onPress={() => onPrintTicket(order)}
          accessibilityRole="button"
          accessibilityLabel={translate("restaurant.kitchenOrder.printTicket", isSw ? 'sw' : 'en', { v0: order.orderNumber })}
          testID={`kitchen-print-${order.id}`}
        >
          <Ionicons name="print-outline" size={20} color={colors.textPrimary} />
          <Text style={[styles.utilText, { color: colors.textPrimary }]}>{translate("restaurant.kitchenOrder.print", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.footer}>
        {order.status === 'PREPARING' && isReadyLocked ? (
          <View style={[styles.primaryBtn, { backgroundColor: colors.surfaceMuted, borderWidth: 1.5, borderColor: colors.border }]}>
            <Ionicons name="lock-closed-outline" size={20} color={colors.textSecondary} />
            <Text style={[styles.primaryText, { color: colors.textSecondary }]}>
              {translate("restaurant.kitchenOrder.readyIn", isSw ? 'sw' : 'en', { v0: formatAlertDurationMmSs(readyLockRemaining) })}
            </Text>
          </View>
        ) : (
          <OrderActionBar
            order={order}
            usualPrepMinutes={usualPrepMinutes}
            busyDelayMinutes={busyDelayMinutes}
            kitchenStaffCanAccept={kitchenStaffCanAccept}
            userRole={userRole}
            isPending={isPending}
            errorMessage={errorMessage}
            language={language}
            onAcceptOrder={onAcceptOrder}
            onRejectOrder={onRequestReject}
            onAdvanceStatus={onAdvanceStatus}
            onDelayOrder={onDelayOrder}
          />
        )}
      </View>
    </View>
  );
};
