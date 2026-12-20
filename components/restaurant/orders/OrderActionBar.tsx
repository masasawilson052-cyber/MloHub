import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order, OrderStatus } from '../../../types/domain';
import { RestaurantRole } from '../../../types/auth';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { getNextActionForOrder } from '../../../utils/orderActionHelpers';
import { DeliveryAssigneeChips } from './DeliveryAssigneeChips';

export { getNextActionForOrder } from '../../../utils/orderActionHelpers';

const PREP_CHIPS = [10, 15, 20, 30, 45, 60] as const;
const DELAY_CHIPS = [5, 10, 15, 30] as const;

export interface OrderActionBarProps {
  order: Order;
  usualPrepMinutes?: number;
  busyDelayMinutes?: number;
  kitchenStaffCanAccept?: boolean;
  userRole?: RestaurantRole;
  isPending?: boolean;
  errorMessage?: string;
  language: 'en' | 'sw';
  onAcceptOrder?: (orderId: string, prepMinutes: number) => Promise<void> | void;
  onRejectOrder?: (order: Order) => void;
  onAdvanceStatus?: (orderId: string, nextStatus: OrderStatus) => Promise<void> | void;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void> | void;
  deliveryMembers?: Array<{ id: string; fullName: string }>;
  onAssignDelivery?: (_orderId: string, _deliveryMemberId: string | null) => Promise<void>;
}

export const OrderActionBar: React.FC<OrderActionBarProps> = ({
  order,
  usualPrepMinutes = 20,
  busyDelayMinutes = 0,
  kitchenStaffCanAccept = true,
  userRole,
  isPending = false,
  errorMessage,
  language,
  onAcceptOrder,
  onRejectOrder,
  onAdvanceStatus,
  onDelayOrder,
  deliveryMembers,
  onAssignDelivery,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const defaultPrep = Math.min(120, Math.max(5, usualPrepMinutes + busyDelayMinutes));
  const [selectedPrep, setSelectedPrep] = useState<number>(defaultPrep);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [customText, setCustomText] = useState('');
  const [showDelayPicker, setShowDelayPicker] = useState(false);
  const [showDeliveryPicker, setShowDeliveryPicker] = useState(false);

  const isManagerOrOwner = !userRole || userRole === 'OWNER' || userRole === 'MANAGER';
  const canAccept = isManagerOrOwner || (userRole === 'CHEF' && kitchenStaffCanAccept);
  const canReject = isManagerOrOwner;
  const canDelay =
    (order.status === 'ACCEPTED' || order.status === 'PREPARING') &&
    !order.delayedAt &&
    Boolean(onDelayOrder);

  const isPaidOrTest =
    order.paymentStatus === 'SUCCESS' ||
    order.paymentStatus === 'PENDING_CASH' ||
    Boolean(order.isTestOrder);
  const nextAction = getNextActionForOrder(order, language);
  const canTriggerNext =
    nextAction &&
    (isManagerOrOwner ||
      (userRole === 'CHEF' && (nextAction.nextStatus === 'PREPARING' || nextAction.nextStatus === 'READY')));

  const handleOneTapAccept = (mins: number) => {
    if (isPending || !onAcceptOrder) return;
    setShowTimePicker(false);
    void onAcceptOrder(order.id, mins);
  };

  return (
    <View style={styles.container}>
      {order.autoAccepted ? (
        <View style={styles.autoAcceptedBanner}>
          <Ionicons name="flash-outline" size={14} color={colors.success} />
          <Text style={styles.autoAcceptedText}>
            {translate('portal.actionBar.autoAcceptedBanner', language, {
              mins: order.estimatedPrepMinutes ?? defaultPrep,
            })}
          </Text>
        </View>
      ) : null}

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      {order.status === 'PENDING' ? (
        isPaidOrTest ? (
          <View style={styles.block}>
            <View style={styles.row}>
              {canAccept && onAcceptOrder ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, isPending && styles.disabledBtn]}
                  disabled={isPending}
                  onPress={() => handleOneTapAccept(selectedPrep)}
                  accessibilityRole="button"
                  accessibilityLabel={translate('portal.actionBar.acceptWithMins', language, { mins: selectedPrep })}
                >
                  <Ionicons name="checkmark-outline" size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>
                    {isPending
                      ? translate('portal.orders.sending', language)
                      : translate('portal.actionBar.acceptWithMins', language, { mins: selectedPrep })}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {canAccept && onAcceptOrder ? (
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  disabled={isPending}
                  onPress={() => setShowTimePicker((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={translate('portal.actionBar.changeTime', language)}
                >
                  <Ionicons name="time-outline" size={15} color={colors.textPrimary} />
                  <Text style={styles.secondaryBtnText}>
                    {translate('portal.actionBar.changeTime', language)}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {canReject && onRejectOrder ? (
                <TouchableOpacity
                  style={[styles.rejectBtn, isPending && styles.disabledBtn]}
                  disabled={isPending}
                  onPress={() => onRejectOrder(order)}
                  accessibilityRole="button"
                  accessibilityLabel={translate('portal.actionBar.reject', language)}
                >
                  <Text style={styles.rejectBtnText}>
                    {translate('portal.actionBar.reject', language)}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {showTimePicker ? (
              <View style={styles.chipsWrap}>
                {PREP_CHIPS.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.chip, selectedPrep === m && styles.chipActive]}
                    onPress={() => {
                      setSelectedPrep(m);
                      handleOneTapAccept(m);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.chipText, selectedPrep === m && styles.chipTextActive]}>
                      {`${m} ${translate('common.ui.min', language)}`}
                    </Text>
                  </TouchableOpacity>
                ))}
                <View style={styles.customRow}>
                  <TextInput
                    style={styles.customInput}
                    value={customText}
                    onChangeText={setCustomText}
                    keyboardType="numeric"
                    placeholder={translate('portal.actionBar.customMins', language)}
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                  <TouchableOpacity
                    style={styles.customGoBtn}
                    onPress={() => {
                      const n = Math.min(120, Math.max(5, parseInt(customText, 10) || defaultPrep));
                      setSelectedPrep(n);
                      handleOneTapAccept(n);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={translate('portal.actionBar.acceptWithMins', language, { mins: customText || defaultPrep })}
                  >
                    <Ionicons name="checkmark" size={16} color={colors.onPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.unpaidBanner}>
            <Ionicons name="time-outline" size={14} color={colors.warning} />
            <Text style={styles.unpaidText}>
              {translate('restaurant.incomingOrders.waitingForCustomerPayment', language)}
            </Text>
          </View>
        )
      ) : (
        <View style={styles.block}>
          <View style={styles.row}>
            {canTriggerNext && nextAction && onAdvanceStatus ? (
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  nextAction.tone === 'success' && { backgroundColor: colors.success },
                  nextAction.tone === 'info' && { backgroundColor: colors.info },
                  isPending && styles.disabledBtn,
                ]}
                disabled={isPending}
                onPress={() => {
                  if (nextAction.nextStatus === 'OUT_FOR_DELIVERY' && onAssignDelivery) {
                    setShowDeliveryPicker((v) => !v);
                    return;
                  }
                  void onAdvanceStatus(order.id, nextAction.nextStatus);
                }}
                accessibilityRole="button"
                accessibilityLabel={nextAction.label}
              >
                <Ionicons name={nextAction.icon as any} size={18} color={colors.onPrimary} />
                <Text style={styles.primaryBtnText}>
                  {isPending ? translate('portal.orders.sending', language) : nextAction.label}
                </Text>
              </TouchableOpacity>
            ) : null}

            {showDeliveryPicker && nextAction?.nextStatus === 'OUT_FOR_DELIVERY' && onAdvanceStatus && onAssignDelivery ? (
              <DeliveryAssigneeChips
                orderId={order.id}
                deliveryMembers={deliveryMembers}
                language={language}
                styles={styles}
                onPick={(memberId) => {
                  setShowDeliveryPicker(false);
                  void (async () => {
                    await onAssignDelivery(order.id, memberId);
                    await onAdvanceStatus(order.id, 'OUT_FOR_DELIVERY');
                  })();
                }}
              />
            ) : null}

            {canDelay ? (
              <TouchableOpacity
                style={styles.secondaryBtn}
                disabled={isPending}
                onPress={() => setShowDelayPicker((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={translate('portal.actionBar.delay', language)}
              >
                <Ionicons name="hourglass-outline" size={15} color={colors.textPrimary} />
                <Text style={styles.secondaryBtnText}>
                  {translate('portal.actionBar.delay', language)}
                </Text>
              </TouchableOpacity>
            ) : null}

            {canReject && onRejectOrder && (order.status === 'ACCEPTED' || order.status === 'PREPARING') ? (
              <TouchableOpacity
                style={[styles.rejectBtn, isPending && styles.disabledBtn]}
                disabled={isPending}
                onPress={() => onRejectOrder(order)}
                accessibilityRole="button"
                accessibilityLabel={translate('portal.actionBar.reject', language)}
              >
                <Text style={styles.rejectBtnText}>{translate('portal.actionBar.reject', language)}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {showDelayPicker && onDelayOrder ? (
            <View style={styles.chipsWrap}>
              {DELAY_CHIPS.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={styles.chip}
                  onPress={() => {
                    setShowDelayPicker(false);
                    void onDelayOrder(order.id, m);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.chipText}>
                    {translate('portal.actionBar.delayPlus', language, { mins: m })}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: Spacing.xs },
    block: { gap: Spacing.xs },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.xs },
    primaryBtn: {
      flex: 1,
      minWidth: 140,
      minHeight: 46,
      borderRadius: Radii.md,
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: Spacing.md,
    },
    primaryBtnText: { ...Typography.label, color: colors.onPrimary, fontWeight: '700' },
    secondaryBtn: {
      minHeight: 46,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
    },
    secondaryBtnText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    rejectBtn: {
      minHeight: 46,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.sm,
    },
    rejectBtnText: { ...Typography.caption, color: colors.danger, fontWeight: '700' },
    disabledBtn: { opacity: 0.55 },
    chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    chip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 8,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      minHeight: 36,
      justifyContent: 'center',
    },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    chipText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    chipTextActive: { color: colors.primary },
    customRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    customInput: {
      width: 72,
      minHeight: 36,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.xs,
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
      ...Typography.caption,
    },
    customGoBtn: { width: 36, height: 36, borderRadius: Radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    autoAcceptedBanner: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.successSoft, paddingHorizontal: Spacing.sm, paddingVertical: 6, borderRadius: Radii.sm },
    autoAcceptedText: { ...Typography.caption, color: colors.success, fontWeight: '700' },
    errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.dangerSoft, paddingHorizontal: Spacing.sm, paddingVertical: 6, borderRadius: Radii.sm },
    errorText: { ...Typography.caption, color: colors.danger, fontWeight: '700' },
    unpaidBanner: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.warningSoft, paddingHorizontal: Spacing.sm, paddingVertical: 8, borderRadius: Radii.sm },
    unpaidText: { ...Typography.caption, color: colors.warning, fontWeight: '600', flex: 1 },
  });
