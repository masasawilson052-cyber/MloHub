import { IncomingOrderModals } from './orders/IncomingOrderModals';
import { IncomingOrderCard } from './orders/IncomingOrderCard';
import { OrderHistoryModal } from './orders/OrderHistoryModal';
import { createStyles } from './orders/incomingOrdersStyles';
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
  restaurantId?: string;
  branchId?: string;
  usualPrepMinutes?: number;
  busyDelayMinutes?: number;
  kitchenStaffCanAccept?: boolean;
  pendingOrderIds?: Record<string, boolean>;
  failedOrderErrors?: Record<string, string>;
  onAcceptOrder: (orderId: string, estimatedPrepMinutes: number) => Promise<void>;
  onRejectOrder: (orderId: string, reason: string) => Promise<void>;
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void>;
  onOpenOrder?: (orderId: string) => void;
  language?: 'en' | 'sw';
  userRole?: RestaurantRole;
}

export const IncomingOrdersPanel: React.FC<IncomingOrdersPanelProps> = ({
  orders,
  restaurantId,
  branchId,
  usualPrepMinutes = 20,
  busyDelayMinutes = 0,
  kitchenStaffCanAccept = true,
  pendingOrderIds = {},
  failedOrderErrors = {},
  onAcceptOrder,
  onRejectOrder,
  onUpdateStatus,
  onDelayOrder,
  onOpenOrder,
  language = 'en',
  userRole,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED'>('ALL');
  const [orderIssues, setOrderIssues] = useState<Record<string, OrderIssue>>({});
  const [expandedDetailIds, setExpandedDetailIds] = useState<Record<string, boolean>>({});
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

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
        {restaurantId ? (
          <TouchableOpacity
            style={styles.filterChip}
            onPress={() => setIsHistoryOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={translate('portal.orders.historyBtn', language)}
          >
            <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.filterChipText}>{translate('portal.orders.historyBtn', language)}</Text>
          </TouchableOpacity>
        ) : null}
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
            <IncomingOrderCard
              key={order.id}
              order={order}
              usualPrepMinutes={usualPrepMinutes}
              busyDelayMinutes={busyDelayMinutes}
              kitchenStaffCanAccept={kitchenStaffCanAccept}
              isPending={Boolean(pendingOrderIds[order.id])}
              errorMessage={failedOrderErrors[order.id]}
              onAcceptOrder={onAcceptOrder}
              onDelayOrder={onDelayOrder}
              orderIssues={orderIssues}
              setOrderIssues={setOrderIssues}
              expandedDetailIds={expandedDetailIds}
              setExpandedDetailIds={setExpandedDetailIds}
              getStatusBadge={getStatusBadge}
              onOpenOrder={onOpenOrder}
              onUpdateStatus={onUpdateStatus}
              setAcceptingOrder={setAcceptingOrder}
              setPrepMinutes={setPrepMinutes}
              setIsCustomPrep={setIsCustomPrep}
              setCustomPrepMinutesText={setCustomPrepMinutesText}
              setRejectingOrder={setRejectingOrder}
              setRejectionReason={setRejectionReason}
              setCustomReason={setCustomReason}
              userRole={userRole}
              language={language}
              colors={colors}
              styles={styles}
            />
          ))
        )}
      </ScrollView>

      <IncomingOrderModals
        acceptingOrder={acceptingOrder} setAcceptingOrder={setAcceptingOrder}
        isCustomPrep={isCustomPrep} setIsCustomPrep={setIsCustomPrep}
        prepMinutes={prepMinutes} setPrepMinutes={setPrepMinutes}
        customPrepMinutesText={customPrepMinutesText} setCustomPrepMinutesText={setCustomPrepMinutesText}
        isSubmittingAccept={isSubmittingAccept} handleConfirmAccept={handleConfirmAccept}
        rejectingOrder={rejectingOrder} setRejectingOrder={setRejectingOrder}
        rejectReasonOptions={rejectReasonOptions} rejectionReason={rejectionReason}
        setRejectionReason={setRejectionReason} customReason={customReason}
        setCustomReason={setCustomReason} isSubmittingReject={isSubmittingReject}
        handleConfirmReject={handleConfirmReject} language={language} colors={colors} styles={styles}
      />
      {restaurantId ? (
        <OrderHistoryModal
          visible={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          restaurantId={restaurantId}
          branchId={branchId}
          language={language}
        />
      ) : null}
    </View>
  );
};
