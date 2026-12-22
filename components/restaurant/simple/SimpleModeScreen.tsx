import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { translate } from '../../../i18n/translate';
import { formatTzs } from '../../../utils/formatters';
import { formatDropoffPreferenceLabel, formatUtensilsLabel } from '../../../utils/arrivalWindow';
import { formatDateTime } from '../../../utils/format';
import { Order, OrderStatus, MenuItem, RestaurantDailyPerformance } from '../../../types/domain';
import { RestaurantRole } from '../../../types/auth';
import { PortalBranchSummary } from '../../../repositories/portalWorkspace.repository';
import { OrderActionBar } from '../orders/OrderActionBar';
import { getNextActionForOrder } from '../../../utils/orderActionHelpers';
import { SimplePauseSheet } from './SimplePauseSheet';
import { createSimpleModeStyles } from './simpleModeStyles';

export interface SimpleModeScreenProps {
  orders: Order[];
  menuItems: MenuItem[];
  activeBranch?: PortalBranchSummary;
  dailyPerformance?: RestaurantDailyPerformance | null;
  pendingOrderIds: Record<string, boolean>;
  failedOrderErrors: Record<string, string>;
  userRole: RestaurantRole;
  language: 'en' | 'sw';
  onAcceptOrder: (orderId: string, prepMinutes: number) => Promise<void>;
  onRejectOrder: (orderId: string, reason: string) => Promise<void>;
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void>;
  onToggleAvailability: (itemId: string, isAvailable: boolean) => Promise<void>;
  onPauseBranch: (reason: string, durationMinutes: number) => Promise<void>;
  onResumeBranch: () => Promise<void>;
  onOpenMore: () => void;
  onSwitchToFull: () => void;
}

export const SimpleModeScreen: React.FC<SimpleModeScreenProps> = ({
  orders,
  menuItems,
  activeBranch,
  dailyPerformance,
  pendingOrderIds,
  failedOrderErrors,
  userRole,
  language,
  onAcceptOrder,
  onRejectOrder,
  onUpdateStatus,
  onDelayOrder,
  onToggleAvailability,
  onPauseBranch,
  onResumeBranch,
  onOpenMore,
  onSwitchToFull,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createSimpleModeStyles);
  const [pauseSheetOpen, setPauseSheetOpen] = useState(false);
  const [isUpdatingShop, setIsUpdatingShop] = useState(false);

  const newOrders = orders.filter((o) => o.status === 'PENDING');
  const activeOrders = orders.filter(
    (o) => o.status === 'ACCEPTED' || o.status === 'PREPARING' || o.status === 'READY' || o.status === 'OUT_FOR_DELIVERY'
  );

  const isPaused = activeBranch?.operationalMode === 'PAUSED' || activeBranch?.operationalMode === 'CLOSED';
  const usualPrep = activeBranch?.usualPrepMinutes ?? activeBranch?.basePrepMinutes ?? 20;
  const busyDelay = activeBranch?.busyDelayMinutes ?? 0;

  const ordersCount = dailyPerformance?.ordersCount ?? 0;
  const showMoney = Boolean(dailyPerformance?.canViewFinance && typeof dailyPerformance?.netEarningsTzs === 'number');
  const todayLine = showMoney
    ? translate('portal.simple.todayLineWithMoney', language, {
        count: String(ordersCount),
        money: formatTzs(dailyPerformance?.netEarningsTzs || 0),
      })
    : translate('portal.simple.todayLineOrders', language, { count: String(ordersCount) });

  const handleConfirmPause = async (reason: string, durationMinutes: number) => {
    setIsUpdatingShop(true);
    try {
      await onPauseBranch(reason, durationMinutes);
      setPauseSheetOpen(false);
    } finally {
      setIsUpdatingShop(false);
    }
  };

  const handleResume = async () => {
    setIsUpdatingShop(true);
    try {
      await onResumeBranch();
    } finally {
      setIsUpdatingShop(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* (d) Today's orders & money in one line */}
        <View style={[styles.todayStrip, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="today-outline" size={20} color={colors.primary} />
          <Text style={[styles.todayText, { color: colors.textPrimary }]} numberOfLines={1}>
            {todayLine}
          </Text>
          <TouchableOpacity
            onPress={onSwitchToFull}
            style={[styles.modePill, { backgroundColor: colors.surfaceInteractive, borderColor: colors.border }]}
            accessibilityRole="button"
          >
            <Text style={[styles.modePillText, { color: colors.textSecondary }]}>
              {translate('portal.simple.switchToFull', language)}
            </Text>
          </TouchableOpacity>
        </View>

        {/* (c) Open / Paused switch */}
        <View
          style={[
            styles.shopCard,
            {
              backgroundColor: isPaused ? colors.warningSoft : colors.successSoft,
              borderColor: isPaused ? colors.warning : colors.success,
            },
          ]}
        >
          <View style={styles.shopInfo}>
            <Ionicons
              name={isPaused ? 'pause-circle' : 'checkmark-circle'}
              size={24}
              color={isPaused ? colors.warning : colors.success}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.shopTitle, { color: colors.textPrimary }]}>
                {isPaused
                  ? translate('portal.simple.shopPaused', language)
                  : translate('portal.simple.shopOpen', language)}
              </Text>
              {isPaused && activeBranch?.pausedUntil ? (
                <Text style={[styles.shopSub, { color: colors.textSecondary }]}>
                  {translate('portal.simple.pausedUntil', language, { time: formatDateTime(activeBranch.pausedUntil, language) })}
                </Text>
              ) : null}
            </View>
          </View>
          <TouchableOpacity
            style={[
              styles.bigBtn,
              { backgroundColor: isPaused ? colors.success : colors.warning, opacity: isUpdatingShop ? 0.65 : 1 },
            ]}
            disabled={isUpdatingShop}
            onPress={() => (isPaused ? void handleResume() : setPauseSheetOpen(true))}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Ionicons name={isPaused ? 'play-outline' : 'pause-outline'} size={22} color={colors.onPrimary} />
            <Text style={styles.bigBtnText}>
              {isPaused
                ? translate('portal.simple.resumeShop', language)
                : translate('portal.simple.pauseShop', language)}
            </Text>
          </TouchableOpacity>
        </View>

        {/* (a) New orders */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {`${translate('portal.simple.newOrders', language)} (${newOrders.length})`}
          </Text>
          {newOrders.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {translate('portal.simple.noNewOrders', language)}
              </Text>
            </View>
          ) : (
            newOrders.map((order) => (
              <View key={order.id} style={[styles.orderCard, { backgroundColor: colors.card, borderColor: colors.primary }]}>
                <View style={styles.orderHeader}>
                  <Text style={[styles.orderNumber, { color: colors.textPrimary }]}>{`#${order.orderNumber}`}</Text>
                  <Text style={[styles.orderTotal, { color: colors.primary }]}>{formatTzs(order.totalTzs)}</Text>
                </View>
                {(order.items || []).map((it, idx) => (
                  <Text key={it.id || idx} style={[styles.itemLine, { color: colors.textPrimary }]}>
                    {`${it.quantity}× ${it.itemNameSnapshot}`}
                  </Text>
                ))}
                {order.specialInstructions ? (
                  <Text style={[styles.noteText, { color: colors.warning }]}>{order.specialInstructions}</Text>
                ) : null}
                {order.dropoffPreference ? (
                  <Text style={[styles.noteText, { color: colors.textSecondary }]}>
                    {formatDropoffPreferenceLabel(order.dropoffPreference, language)}
                  </Text>
                ) : null}
                {order.wantsUtensils ? (
                  <Text style={[styles.noteText, { color: colors.textSecondary }]}>
                    {formatUtensilsLabel(order.wantsUtensils, language)}
                  </Text>
                ) : null}
                <OrderActionBar
                  order={order}
                  usualPrepMinutes={usualPrep}
                  busyDelayMinutes={busyDelay}
                  kitchenStaffCanAccept={activeBranch?.kitchenStaffCanAccept !== false}
                  userRole={userRole}
                  isPending={Boolean(pendingOrderIds[order.id])}
                  errorMessage={failedOrderErrors[order.id]}
                  language={language}
                  onAcceptOrder={onAcceptOrder}
                  onRejectOrder={(ord) => void onRejectOrder(ord.id, 'ITEM_SOLD_OUT')}
                  onAdvanceStatus={onUpdateStatus}
                  onDelayOrder={onDelayOrder}
                />
              </View>
            ))
          )}
        </View>

        {/* (b) Cooking & Ready orders with one big 56 px next-step button */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {`${translate('portal.simple.cookingAndReady', language)} (${activeOrders.length})`}
          </Text>
          {activeOrders.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {translate('portal.simple.noActiveCooking', language)}
              </Text>
            </View>
          ) : (
            activeOrders.map((order) => {
              const nextAction = getNextActionForOrder(order, language);
              const isBusy = Boolean(pendingOrderIds[order.id]);
              return (
                <View key={order.id} style={[styles.orderCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.orderHeader}>
                    <Text style={[styles.orderNumber, { color: colors.textPrimary }]}>{`#${order.orderNumber}`}</Text>
                    <Text style={[styles.statusBadge, { color: colors.primary }]}>{order.status}</Text>
                  </View>
                  {(order.items || []).map((it, idx) => (
                    <Text key={it.id || idx} style={[styles.itemLine, { color: colors.textPrimary }]}>
                      {`${it.quantity}× ${it.itemNameSnapshot}`}
                    </Text>
                  ))}
                  {nextAction ? (
                    <TouchableOpacity
                      style={[styles.bigBtn, { backgroundColor: colors.primary, opacity: isBusy ? 0.65 : 1 }]}
                      disabled={isBusy}
                      onPress={() => void onUpdateStatus(order.id, nextAction.nextStatus)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                    >
                      <Ionicons name="checkmark-done-outline" size={22} color={colors.onPrimary} />
                      <Text style={styles.bigBtnText}>
                        {isBusy ? translate('portal.orders.sending', language) : nextAction.label}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })
          )}
        </View>

        {/* (e) Sold out list with one-tap toggles */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {translate('portal.simple.soldOutTitle', language)}
          </Text>
          <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>
            {translate('portal.simple.soldOutHint', language)}
          </Text>
          <View style={[styles.soldOutCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {menuItems.slice(0, 20).map((dish, idx) => (
              <TouchableOpacity
                key={dish.id}
                style={[
                  styles.dishRow,
                  idx < Math.min(menuItems.length, 20) - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                ]}
                onPress={() => void onToggleAvailability(dish.id, !dish.isAvailable)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.dishName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {dish.nameSw && language === 'sw' ? dish.nameSw : dish.nameEn || dish.name}
                </Text>
                <View
                  style={[
                    styles.availPill,
                    { backgroundColor: dish.isAvailable ? colors.successSoft : colors.dangerSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.availPillText,
                      { color: dish.isAvailable ? colors.success : colors.danger },
                    ]}
                  >
                    {dish.isAvailable
                      ? translate('portal.simple.available', language)
                      : translate('portal.simple.soldOut', language)}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Everything else under one "More" button */}
        <TouchableOpacity
          style={[styles.moreBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={onOpenMore}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Ionicons name="grid-outline" size={22} color={colors.textPrimary} />
          <Text style={[styles.moreBtnText, { color: colors.textPrimary }]}>
            {translate('portal.simple.moreBtn', language)}
          </Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </TouchableOpacity>
      </ScrollView>

      <SimplePauseSheet
        visible={pauseSheetOpen}
        language={language}
        isSubmitting={isUpdatingShop}
        onClose={() => setPauseSheetOpen(false)}
        onConfirmPause={handleConfirmPause}
      />
    </View>
  );
};
