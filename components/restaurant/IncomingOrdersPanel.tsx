import { useThemedStyles } from '../../hooks/useThemedStyles';
import { pickLocalized } from '../../i18n/translate';
import { formatDateTime } from '../../utils/format';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { Order, OrderStatus } from '../../types/domain';
import { RestaurantRole } from '../../types/auth';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { OrderIssueResponseCard } from './OrderIssueResponseCard';
import { OrderAcceptCountdown } from './alerts/OrderAcceptCountdown';
import { OrderIssue } from '../../repositories/orderIssues.repository';
import { supabase } from '../../lib/supabase';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface IncomingOrdersPanelProps {
  orders: Order[];
  onAcceptOrder: (orderId: string, estimatedPrepMinutes: number) => Promise<void>;
  onRejectOrder: (orderId: string, reason: string) => Promise<void>;
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onOpenOrder?: (orderId: string) => void;
  language?: 'en' | 'sw';
  userRole?: RestaurantRole;
}

export const IncomingOrdersPanel: React.FC<IncomingOrdersPanelProps> = ({
  orders,
  onAcceptOrder,
  onRejectOrder,
  onUpdateStatus,
  onOpenOrder,
  language = 'en',
  userRole,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED'>('ALL');
  const [orderIssues, setOrderIssues] = useState<Record<string, OrderIssue>>({});
  const [expandedDetailIds, setExpandedDetailIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let isMounted = true;
    const loadIssues = async () => {
      const orderIds = orders.map((o) => o.id);
      if (orderIds.length === 0) return;
      const { data } = await supabase
        .from('order_issues')
        .select('*')
        .in('order_id', orderIds);
      if (isMounted && data) {
        const map: Record<string, OrderIssue> = {};
        for (const row of data) {
          map[row.order_id] = row as OrderIssue;
        }
        setOrderIssues(map);
      }
    };
    loadIssues();
    return () => {
      isMounted = false;
    };
  }, [orders]);

  // Accept Modal State
  const [acceptingOrder, setAcceptingOrder] = useState<Order | null>(null);
  const [prepMinutes, setPrepMinutes] = useState(25);
  const [isCustomPrep, setIsCustomPrep] = useState(false);
  const [customPrepMinutesText, setCustomPrepMinutesText] = useState('25');
  const [isSubmittingAccept, setIsSubmittingAccept] = useState(false);

  // Reject Modal State
  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null);
  const [rejectionReason, setRejectionReason] = useState('Sold out');
  const [customReason, setCustomReason] = useState('');
  const [isSubmittingReject, setIsSubmittingReject] = useState(false);

  const rejectReasonOptions = [
    { value: 'Sold out', code: 'ITEM_SOLD_OUT', labelEn: 'Dish sold out', labelSw: 'Chakula kimeisha' },
    { value: 'Too busy', code: 'KITCHEN_TOO_BUSY', labelEn: 'Kitchen too busy', labelSw: 'Jiko lina shughuli nyingi' },
    { value: 'Closing', code: 'CLOSING_SOON', labelEn: 'Closing soon', labelSw: 'Tunakaribia kufunga' },
    { value: 'Outside delivery area', code: 'OUTSIDE_DELIVERY_AREA', labelEn: 'Outside delivery area', labelSw: 'Nje ya eneo la usafirishaji' },
    { value: 'Cannot fulfil note', code: 'CANNOT_FULFIL_NOTE', labelEn: 'Cannot fulfil special note', labelSw: 'Hatuwezi kutimiza maelezo maalum' },
    { value: 'Other', code: 'OTHER', labelEn: 'Other (add note)', labelSw: 'Nyingine (andika maelezo)' },
  ];

  const openAcceptModal = (order: Order) => {
    onOpenOrder?.(order.id);
    setAcceptingOrder(order);
    setPrepMinutes(25);
    setIsCustomPrep(false);
    setCustomPrepMinutesText('25');
  };

  const filterMap = (o: Order) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'PENDING') return o.status === 'PENDING';
    if (statusFilter === 'PREPARING') return o.status === 'ACCEPTED' || o.status === 'PREPARING';
    if (statusFilter === 'READY') return o.status === 'READY';
    if (statusFilter === 'OUT_FOR_DELIVERY') return o.status === 'OUT_FOR_DELIVERY';
    if (statusFilter === 'COMPLETED') return o.status === 'COMPLETED';
    return true;
  };

  const filteredOrders = orders.filter(filterMap);

  const handleConfirmAccept = async () => {
    if (!acceptingOrder) return;
    try {
      setIsSubmittingAccept(true);
      const minutesToUse = isCustomPrep
        ? Math.max(5, parseInt(customPrepMinutesText, 10) || 25)
        : prepMinutes;
      await onAcceptOrder(acceptingOrder.id, minutesToUse);
      setAcceptingOrder(null);
    } finally {
      setIsSubmittingAccept(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectingOrder) return;
    if (rejectionReason === 'Other' && !customReason.trim()) return;
    const finalReason = rejectionReason === 'Other' ? customReason.trim() : rejectionReason;
    try {
      setIsSubmittingReject(true);
      await onRejectOrder(rejectingOrder.id, finalReason);
      setRejectingOrder(null);
      setCustomReason('');
    } finally {
      setIsSubmittingReject(false);
    }
  };

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'PENDING':
        return <Badge label="Received" variant="warning" size="sm" />;
      case 'ACCEPTED':
        return <Badge label="Accepted" variant="info" size="sm" />;
      case 'PREPARING':
        return <Badge label="Cooking" variant="accent" size="sm" />;
      case 'READY':
        return <Badge label="Ready" variant="success" size="sm" />;
      case 'OUT_FOR_DELIVERY':
        return <Badge label="Dispatched" variant="info" size="sm" />;
      case 'COMPLETED':
        return <Badge label="Completed" variant="neutral" size="sm" />;
      case 'REJECTED':
      case 'CANCELLED':
        return <Badge label={status} variant="error" size="sm" />;
      default:
        return <Badge label={status} variant="neutral" size="sm" />;
    }
  };

  return (
    <View style={styles.container}>
      {/* Filter Tabs */}
      <View style={styles.filterBar}>
        {(['ALL', 'PENDING', 'PREPARING', 'READY', 'COMPLETED'] as const).map((tab) => {
          const isActive = statusFilter === tab;
          let count = 0;
          if (tab === 'ALL') count = orders.length;
          else if (tab === 'PENDING') count = orders.filter((o) => o.status === 'PENDING').length;
          else if (tab === 'PREPARING') count = orders.filter((o) => o.status === 'ACCEPTED' || o.status === 'PREPARING').length;
          else if (tab === 'READY') count = orders.filter((o) => o.status === 'READY').length;
          else if (tab === 'COMPLETED') count = orders.filter((o) => o.status === 'COMPLETED').length;

          return (
            <TouchableOpacity
              key={tab}
              style={[styles.filterChip, isActive && styles.filterChipActive]}
              onPress={() => setStatusFilter(tab)}
              accessibilityRole="button"
            >
              <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                {tab === 'ALL'
                  ? 'All Orders'
                  : tab === 'PENDING'
                  ? 'Received'
                  : tab === 'PREPARING'
                  ? 'Cooking'
                  : tab === 'READY'
                  ? 'Ready'
                  : 'Completed'}
              </Text>
              {count > 0 && (
                <View style={[styles.filterCountBadge, isActive && styles.filterCountBadgeActive]}>
                  <Text style={[styles.filterCountText, isActive && styles.filterCountTextActive]}>
                    {count}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Orders List */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollList}
      >
        {filteredOrders.length === 0 ? (
          <EmptyState
            title="No Orders in this Queue"
            message="Incoming orders placed by customers will appear here with live updates."
            icon="receipt-outline"
          />
        ) : (
          filteredOrders.map((order) => (
            <View key={order.id} style={styles.orderCard}>
              <View style={styles.orderCardHeader}>
                <View style={styles.orderMetaLeft}>
                  <Text style={styles.orderNumber}>#{order.orderNumber}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons
                      name={order.fulfillmentType === 'Delivery' ? 'bicycle-outline' : order.fulfillmentType === 'Takeaway' ? 'bag-handle-outline' : 'restaurant-outline'}
                      size={14}
                      color={colors.textSecondary}
                    />
                    <Text style={styles.orderFulfillment}>{order.fulfillmentType}</Text>
                  </View>
                  {order.status === 'PENDING' && order.paymentStatus === 'SUCCESS' && order.acceptByAt ? (
                    <View style={{ marginTop: 6 }}>
                      <OrderAcceptCountdown acceptByAt={order.acceptByAt} language={language} />
                    </View>
                  ) : null}
                </View>
                <View style={styles.orderMetaRight}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {order.status === 'PENDING' ? (
                      order.paymentStatus === 'SUCCESS' ? (
                        <Badge label="NEW • PAID" variant="success" size="sm" />
                      ) : (
                        <Badge label="PAYMENT PENDING" variant="warning" size="sm" />
                      )
                    ) : (
                      <>
                        {getStatusBadge(order.status)}
                        <Badge
                          label={order.paymentStatus === 'SUCCESS' ? 'Paid' : order.paymentStatus}
                          variant={order.paymentStatus === 'SUCCESS' ? 'success' : 'neutral'}
                          size="sm"
                        />
                      </>
                    )}
                  </View>
                  <Text style={styles.orderTime}>
                    {formatDateTime(order.createdAt, language)}
                  </Text>
                </View>
              </View>

              {/* Items Snapshot */}
              <View style={styles.itemsList}>
                {(order.items || []).map((item, idx) => {
                  const mods = Array.isArray((item as any).selectedModifiers)
                    ? (item as any).selectedModifiers
                    : Array.isArray((item as any).selected_modifiers)
                    ? (item as any).selected_modifiers
                    : [];
                  return (
                    <View key={item.id || idx} style={{ marginBottom: 4 }}>
                      <View style={styles.itemRow}>
                        <Text style={styles.itemQty}>{item.quantity}x</Text>
                        <Text style={styles.itemName} numberOfLines={1}>
                          {item.itemNameSnapshot}
                        </Text>
                        <Text style={styles.itemPrice}>
                          {formatTzs(item.subtotal || item.priceSnapshot * item.quantity)}
                        </Text>
                      </View>
                      {mods.length > 0 && (
                        <View style={{ paddingLeft: 28, marginTop: 2, gap: 1 }}>
                          {mods.map((mod: any, mIdx: number) => {
                            const modLabel =
                              mod.option_name || mod.optionName || mod.name || '';
                            const modGroup =
                              mod.group_name || mod.groupName || '';
                            const delta = Number(mod.price_delta_tzs ?? mod.priceDeltaTzs ?? 0);
                            if (!modLabel) return null;
                            return (
                              <Text
                                key={mod.option_id || mod.optionId || mIdx}
                                style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}
                              >
                                + {modGroup ? `${modGroup}: ` : ''}{modLabel}
                                {delta > 0 ? ` (+${formatTzs(delta)})` : ''}
                              </Text>
                            );
                          })}
                        </View>
                      )}
                      {item.specialNotes ? (
                        <Text style={{ paddingLeft: 28, fontSize: Typography.caption.fontSize, fontStyle: 'italic', color: colors.textMuted, marginTop: 2 }}>
                          Note: {item.specialNotes}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {order.specialInstructions && (
                <View style={styles.notesBox}>
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.notesText}>{order.specialInstructions}</Text>
                </View>
              )}

              {/* Customer Reported Issue Card */}
              {orderIssues[order.id] ? (
                <OrderIssueResponseCard
                  issue={orderIssues[order.id]}
                  onResponded={async () => {
                    const { data } = await supabase
                      .from('order_issues')
                      .select('*')
                      .eq('order_id', order.id)
                      .maybeSingle();
                    if (data) {
                      setOrderIssues((prev) => ({ ...prev, [order.id]: data as OrderIssue }));
                    }
                  }}
                  language={language}
                />
              ) : null}

              {/* Bill & Actions */}
              <View style={styles.orderFooter}>
                <View>
                  <Text style={styles.totalLabel}>{translate('portal.orders.restaurantEarnings', language)}</Text>
                  <Text style={styles.totalVal}>{formatTzs((order.subtotalTzs ?? order.totalTzs) + (order.fulfillmentType === 'Delivery' ? (order.deliveryFeeTzs || 0) : 0))}</Text>
                  <TouchableOpacity
                    onPress={() => setExpandedDetailIds((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
                    accessibilityRole="button"
                    accessibilityLabel={translate('portal.orders.showDetails', language)}
                    style={{ marginTop: 4 }}
                  >
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.primary, fontWeight: '600' }}>
                      {expandedDetailIds[order.id] ? translate('portal.orders.hideDetails', language) : translate('portal.orders.showDetails', language)}
                    </Text>
                  </TouchableOpacity>
                  {expandedDetailIds[order.id] ? (
                    <View style={{ marginTop: 4, gap: 2 }}>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                        {translate('portal.orders.customerTotal', language)}: {formatTzs(order.totalTzs)}
                      </Text>
                      {order.fulfillmentType === 'Delivery' && typeof order.deliveryFeeTzs === 'number' && order.deliveryFeeTzs > 0 ? (
                        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                          {translate("restaurant.earningsTransactions.deliveryFeePaidTo", language)}: {formatTzs(order.deliveryFeeTzs)}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                <View style={styles.actionsRow}>
                  {order.status === 'PENDING' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    <>
                      {order.paymentStatus === 'SUCCESS' ? (
                        <>
                          <TouchableOpacity
                            style={styles.rejectBtn}
                            onPress={() => {
                              onOpenOrder?.(order.id);
                              setRejectionReason('Sold out');
                              setCustomReason('');
                              setRejectingOrder(order);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={translate("restaurant.incomingOrders.reject", language)}
                          >
                            <Text style={styles.rejectBtnText}>
                              {translate("restaurant.incomingOrders.reject2", language)}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.acceptBtn}
                            onPress={() => openAcceptModal(order)}
                            accessibilityRole="button"
                            accessibilityLabel={translate("restaurant.incomingOrders.acceptSetPrepTime", language)}
                          >
                            <Text style={styles.acceptBtnText}>
                              {translate("restaurant.incomingOrders.acceptOrder", language)}
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <View style={styles.unpaidWarningBox}>
                          <Ionicons name="time-outline" size={14} color={colors.warning} />
                          <Text style={styles.unpaidWarningText}>
                            {translate("restaurant.incomingOrders.waitingForCustomerPayment", language)}
                          </Text>
                        </View>
                      )}
                    </>
                  )}

                  {order.status === 'ACCEPTED' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER' || userRole === 'CHEF') && (
                    <TouchableOpacity
                      style={styles.actionTransitionBtn}
                      onPress={() => onUpdateStatus(order.id, 'PREPARING')}
                    >
                      <Ionicons name="flame" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>Start Cooking</Text>
                    </TouchableOpacity>
                  )}

                  {order.status === 'PREPARING' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER' || userRole === 'CHEF') && (
                    <TouchableOpacity
                      style={[styles.actionTransitionBtn, { backgroundColor: colors.success }]}
                      onPress={() => onUpdateStatus(order.id, 'READY')}
                    >
                      <Ionicons name="bag-check" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>Mark Ready</Text>
                    </TouchableOpacity>
                  )}

                  {order.status === 'READY' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    order.fulfillmentType === 'Delivery' ? (
                      <TouchableOpacity
                        style={[styles.actionTransitionBtn, { backgroundColor: colors.info }]}
                        onPress={() => onUpdateStatus(order.id, 'OUT_FOR_DELIVERY')}
                        accessibilityRole="button"
                        accessibilityLabel="Dispatch Order"
                      >
                        <Ionicons name="bicycle" size={16} color={colors.white} />
                        <Text style={styles.actionTransitionText}>Dispatch Order</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.actionTransitionBtn, { backgroundColor: colors.primaryDark }]}
                        onPress={() => onUpdateStatus(order.id, 'COMPLETED')}
                        accessibilityRole="button"
                        accessibilityLabel="Hand to Customer"
                      >
                        <Ionicons name="checkmark-done" size={16} color={colors.white} />
                        <Text style={styles.actionTransitionText}>Hand to Customer</Text>
                      </TouchableOpacity>
                    )
                  )}

                  {order.status === 'OUT_FOR_DELIVERY' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    <TouchableOpacity
                      style={[styles.actionTransitionBtn, { backgroundColor: colors.primaryDark }]}
                      onPress={() => onUpdateStatus(order.id, 'COMPLETED')}
                      accessibilityRole="button"
                      accessibilityLabel="Delivered / Complete"
                    >
                      <Ionicons name="checkmark-done" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>Delivered / Complete</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Accept Modal with Estimated Time */}
      <Modal visible={Boolean(acceptingOrder)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Accept Order #{acceptingOrder?.orderNumber}</Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setAcceptingOrder(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalPrompt}>
              Set estimated preparation time for the customer:
            </Text>

            <View style={styles.prepOptionsRow}>
              {[15, 25, 35, 45].map((mins) => (
                <TouchableOpacity
                  key={mins}
                  style={[styles.prepPill, !isCustomPrep && prepMinutes === mins && styles.prepPillActive]}
                  onPress={() => {
                    setIsCustomPrep(false);
                    setPrepMinutes(mins);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${mins} mins`}
                >
                  <Text style={[styles.prepPillText, !isCustomPrep && prepMinutes === mins && styles.prepPillTextActive]}>
                    {mins}m
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[styles.prepPill, isCustomPrep && styles.prepPillActive]}
                onPress={() => setIsCustomPrep(true)}
                accessibilityRole="button"
                accessibilityLabel="Custom preparation time"
              >
                <Text style={[styles.prepPillText, isCustomPrep && styles.prepPillTextActive]}>
                  Custom
                </Text>
              </TouchableOpacity>
            </View>

            {isCustomPrep && (
              <View style={styles.customPrepBox}>
                <Text style={styles.customPrepLabel}>
                  {translate("restaurant.incomingOrders.customPrepTime", language)}
                </Text>
                <TextInput
                  style={styles.customPrepInput}
                  value={customPrepMinutesText}
                  onChangeText={(val) => {
                    const cleaned = val.replace(/[^0-9]/g, '');
                    setCustomPrepMinutesText(cleaned);
                    const parsed = parseInt(cleaned, 10);
                    if (parsed && parsed > 0) {
                      setPrepMinutes(parsed);
                    }
                  }}
                  keyboardType="numeric"
                  placeholder="50"
                  placeholderTextColor={colors.textMuted}
                />
                <Text style={styles.customPrepUnit}>
                  {translate("restaurant.incomingOrders.mins", language)}
                </Text>
              </View>
            )}

            <View style={styles.modalActionsRow}>
              <Button
                title="Cancel"
                onPress={() => setAcceptingOrder(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={isSubmittingAccept ? 'Accepting...' : 'Confirm & Notify Kitchen'}
                onPress={handleConfirmAccept}
                loading={isSubmittingAccept}
                variant="primary"
                style={{ flex: 2 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Reject Modal with Mandatory Reason */}
      <Modal visible={Boolean(rejectingOrder)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.danger }]}>
                Reject Order #{rejectingOrder?.orderNumber}
              </Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setRejectingOrder(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalPrompt}>
              {translate("restaurant.incomingOrders.selectReasonForRejecting", language)}
            </Text>

            {rejectReasonOptions.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                style={[styles.reasonOption, rejectionReason === opt.value && styles.reasonOptionSelected]}
                onPress={() => setRejectionReason(opt.value)}
              >
                <View style={[styles.radioDot, rejectionReason === opt.value && styles.radioDotActive]} />
                <Text style={styles.reasonText}>{pickLocalized(language, opt.labelEn, opt.labelSw)}</Text>
              </TouchableOpacity>
            ))}

            {rejectionReason === 'Other' && (
              <TextInput
                style={styles.customReasonInput}
                placeholder={translate("restaurant.incomingOrders.specifyRejectionReason", language)}
                value={customReason}
                onChangeText={setCustomReason}
              />
            )}

            <View style={styles.modalActionsRow}>
              <Button
                title={translate("restaurant.incomingOrders.keepOrder", language)}
                onPress={() => setRejectingOrder(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={
                  isSubmittingReject
                    ? translate("restaurant.incomingOrders.rejecting", language)
                    : translate("restaurant.incomingOrders.confirmRejection", language)
                }
                onPress={handleConfirmReject}
                loading={isSubmittingReject}
                disabled={rejectionReason === 'Other' && !customReason.trim()}
                variant="danger"
                style={{ flex: 2 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    padding: Spacing.md,
    maxWidth: 1000,
    width: '100%',
    alignSelf: 'center',
  },
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: 6,
  },
  filterChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  filterChipText: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: colors.onPrimary,
  },
  filterCountBadge: {
    backgroundColor: colors.surfaceInteractive,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radii.full,
  },
  filterCountBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  filterCountText: {
    ...Typography.Caption,
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  filterCountTextActive: {
    color: colors.onPrimary,
  },
  scrollList: {
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
  },
  orderCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  orderCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    paddingBottom: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  orderMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderNumber: {
    ...Typography.H3,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  orderFulfillment: {
    ...Typography.Caption,
    color: colors.textMuted,
    backgroundColor: colors.surfaceInteractive,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  orderMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderTime: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  itemsList: {
    marginVertical: Spacing.xs,
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemQty: {
    ...Typography.BodyMedium,
    fontWeight: '700',
    color: colors.primary,
    width: 28,
  },
  itemName: {
    ...Typography.Body,
    flex: 1,
    color: colors.textPrimary,
  },
  itemPrice: {
    ...Typography.BodyMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  notesBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceInteractive,
    padding: Spacing.xs,
    borderRadius: Radii.sm,
    marginTop: 6,
  },
  notesText: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  orderFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.sm,
    marginTop: Spacing.sm,
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  totalLabel: {
    ...Typography.Caption,
    color: colors.textMuted,
  },
  totalVal: {
    ...Typography.H3,
    color: colors.primary,
    fontWeight: '800',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  acceptBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    minHeight: 48,
    minWidth: 132,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radii.md,
  },
  acceptBtnText: {
    ...Typography.BodyMedium,
    color: colors.onPrimary,
    fontWeight: '800',
  },
  rejectBtn: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1.5,
    borderColor: colors.danger,
    paddingHorizontal: 18,
    paddingVertical: 13,
    minHeight: 48,
    minWidth: 100,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radii.md,
  },
  rejectBtnText: {
    ...Typography.BodyMedium,
    color: colors.danger,
    fontWeight: '800',
  },
  actionTransitionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.md,
  },
  actionTransitionText: {
    ...Typography.Caption,
    color: colors.onPrimary,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    maxWidth: 460,
    width: '100%',
    ...Shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  modalTitle: {
    ...Typography.H3,
    fontWeight: '700',
  },
  modalPrompt: {
    ...Typography.Body,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
  },
  prepOptionsRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.lg,
  },
  prepPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  prepPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  prepPillText: {
    ...Typography.Caption,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  prepPillTextActive: {
    color: colors.primary,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  reasonOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },
  reasonOptionSelected: {
    backgroundColor: colors.surfaceInteractive,
    borderRadius: Radii.sm,
    paddingHorizontal: 8,
  },
  radioDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.border,
  },
  radioDotActive: {
    borderColor: colors.danger,
    backgroundColor: colors.error,
  },
  reasonText: {
    ...Typography.Body,
    color: colors.textPrimary,
  },
  customReasonInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    marginVertical: Spacing.sm,
    ...Typography.Body,
  },
  unpaidWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: colors.warning,
    maxWidth: '100%',
  },
  unpaidWarningText: {
    ...Typography.Caption,
    color: colors.warning,
    fontWeight: '600',
    fontSize: Typography.caption.fontSize,
  },
  customPrepBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: Spacing.md,
    backgroundColor: colors.surfaceInteractive,
    padding: 10,
    borderRadius: Radii.sm,
  },
  customPrepLabel: {
    ...Typography.Caption,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  customPrepInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    minWidth: 60,
    textAlign: 'center',
  },
  customPrepUnit: {
    ...Typography.Caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
});
