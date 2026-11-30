import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order, OrderStatus } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatTzs } from '../../utils/formatters';
import { OrderRepository } from '../../repositories/orders.repository';
import { createOrderProgressStyles as createStyles } from './orderProgressStyles';

interface StepDef {
  key: string;
  labelKey: string;
  icon: keyof typeof Ionicons.glyphMap;
  timestamp?: string;
  isReached: boolean;
  isCurrent: boolean;
}

export interface OrderProgressProps {
  order: Order;
  onOpenHelp?: (order: Order) => void;
}

export const OrderProgress: React.FC<OrderProgressProps> = ({ order, onOpenHelp }) => {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = createStyles(colors);

  const [refundStatus, setRefundStatus] = useState<{
    status: string;
    amountTzs: number;
    updatedAt?: string;
  } | null>(null);

  const isTerminalFailure = order.status === 'CANCELLED' || order.status === 'REJECTED';

  useEffect(() => {
    let isMounted = true;
    if (isTerminalFailure && order.paymentStatus === 'SUCCESS') {
      OrderRepository.getOrderRefundStatus(order.id)
        .then((res) => {
          if (isMounted && res) setRefundStatus(res);
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [order.id, isTerminalFailure, order.paymentStatus]);

  if (isTerminalFailure) {
    const isRejected = order.status === 'REJECTED';
    const failureTitle = isRejected ? t('trackingOrderRejected') : t('trackingOrderCancelled');
    const timeFormatted = formatDarTime(order.cancelledAt || order.updatedAt);

    return (
      <View style={styles.failureContainer}>
        <View style={styles.failureHeader}>
          <View style={styles.failureIconCircle}>
            <Ionicons name="close" size={18} color={colors.white} />
          </View>
          <View style={styles.failureTextWrap}>
            <Text style={styles.failureTitle}>{failureTitle}</Text>
            {timeFormatted ? (
              <Text style={styles.failureTime}>{timeFormatted}</Text>
            ) : null}
          </View>
        </View>

        {order.cancellationReason ? (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonLabel}>{t('trackingReasonLabel')}:</Text>
            <Text style={styles.reasonValue}>{order.cancellationReason}</Text>
          </View>
        ) : null}

        {order.paymentStatus === 'SUCCESS' ? (
          <View style={styles.refundBox}>
            <View style={styles.refundRow}>
              <Ionicons name="card-outline" size={16} color={colors.primary} />
              <Text style={styles.refundLabel}>{t('trackingRefundStatusLabel')}:</Text>
              <Text style={styles.refundBadge}>
                {refundStatus?.status || (language === 'sw' ? 'Inashughulikiwa' : 'Processing')}
              </Text>
            </View>
            {refundStatus?.amountTzs ? (
              <Text style={styles.refundAmount}>
                {formatTzs(refundStatus.amountTzs)}
              </Text>
            ) : (
              <Text style={styles.refundAmount}>{formatTzs(order.totalTzs)}</Text>
            )}
          </View>
        ) : null}

        {onOpenHelp ? (
          <TouchableOpacity
            style={styles.helpButton}
            onPress={() => onOpenHelp(order)}
            activeOpacity={0.8}
          >
            <Ionicons name="help-buoy-outline" size={16} color={colors.primary} />
            <Text style={styles.helpButtonText}>
              {language === 'sw' ? 'Msaada wa Oda' : 'Order Help'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  // Build fulfillment-specific milestones
  const steps: StepDef[] = [];
  const fulfillment = order.fulfillmentType || 'Delivery';
  const status = order.status;

  if (fulfillment === 'Delivery') {
    const stepOrder: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'COMPLETED'];
    const currentIdx =
      status === 'READY'
        ? 2 // Cooking is completed, awaiting dispatch
        : stepOrder.indexOf(status);

    steps.push({
      key: 'received',
      labelKey: 'trackingStepReceived',
      icon: 'receipt-outline',
      timestamp: formatDarTime(order.createdAt),
      isReached: currentIdx >= 0,
      isCurrent: currentIdx === 0,
    });
    steps.push({
      key: 'accepted',
      labelKey: 'trackingStepAccepted',
      icon: 'checkmark-circle-outline',
      timestamp: formatDarTime(order.acceptedAt),
      isReached: currentIdx >= 1,
      isCurrent: currentIdx === 1,
    });
    steps.push({
      key: 'cooking',
      labelKey: 'trackingStepCooking',
      icon: 'flame-outline',
      timestamp: formatDarTime(order.preparingAt || (status === 'READY' ? order.readyAt : undefined)),
      isReached: currentIdx >= 2,
      isCurrent: currentIdx === 2,
    });
    steps.push({
      key: 'on_the_way',
      labelKey: 'trackingStepOnTheWay',
      icon: 'bicycle-outline',
      timestamp: formatDarTime(order.outForDeliveryAt),
      isReached: currentIdx >= 3,
      isCurrent: currentIdx === 3,
    });
    steps.push({
      key: 'delivered',
      labelKey: 'trackingStepDelivered',
      icon: 'checkmark-done-circle-outline',
      timestamp: formatDarTime(order.completedAt),
      isReached: currentIdx >= 4,
      isCurrent: currentIdx === 4,
    });
  } else if (fulfillment === 'Takeaway') {
    const stepOrder: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'COMPLETED'];
    const currentIdx = stepOrder.indexOf(status);

    steps.push({
      key: 'received',
      labelKey: 'trackingStepReceived',
      icon: 'receipt-outline',
      timestamp: formatDarTime(order.createdAt),
      isReached: currentIdx >= 0,
      isCurrent: currentIdx === 0,
    });
    steps.push({
      key: 'accepted',
      labelKey: 'trackingStepAccepted',
      icon: 'checkmark-circle-outline',
      timestamp: formatDarTime(order.acceptedAt),
      isReached: currentIdx >= 1,
      isCurrent: currentIdx === 1,
    });
    steps.push({
      key: 'cooking',
      labelKey: 'trackingStepCooking',
      icon: 'flame-outline',
      timestamp: formatDarTime(order.preparingAt),
      isReached: currentIdx >= 2,
      isCurrent: currentIdx === 2,
    });
    steps.push({
      key: 'ready_pickup',
      labelKey: 'trackingStepReadyForPickup',
      icon: 'bag-check-outline',
      timestamp: formatDarTime(order.readyAt),
      isReached: currentIdx >= 3,
      isCurrent: currentIdx === 3,
    });
    steps.push({
      key: 'picked_up',
      labelKey: 'trackingStepPickedUp',
      icon: 'checkmark-done-circle-outline',
      timestamp: formatDarTime(order.completedAt),
      isReached: currentIdx >= 4,
      isCurrent: currentIdx === 4,
    });
  } else {
    // Dine-In
    const stepOrder: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'COMPLETED'];
    const currentIdx = status === 'READY' ? 2 : stepOrder.indexOf(status);

    steps.push({
      key: 'received',
      labelKey: 'trackingStepReceived',
      icon: 'receipt-outline',
      timestamp: formatDarTime(order.createdAt),
      isReached: currentIdx >= 0,
      isCurrent: currentIdx === 0,
    });
    steps.push({
      key: 'accepted',
      labelKey: 'trackingStepAccepted',
      icon: 'checkmark-circle-outline',
      timestamp: formatDarTime(order.acceptedAt),
      isReached: currentIdx >= 1,
      isCurrent: currentIdx === 1,
    });
    steps.push({
      key: 'cooking',
      labelKey: 'trackingStepCooking',
      icon: 'flame-outline',
      timestamp: formatDarTime(order.preparingAt),
      isReached: currentIdx >= 2,
      isCurrent: currentIdx === 2,
    });
    steps.push({
      key: 'served',
      labelKey: 'trackingStepServed',
      icon: 'restaurant-outline',
      timestamp: formatDarTime(order.completedAt),
      isReached: currentIdx >= 3,
      isCurrent: currentIdx === 3,
    });
  }

  return (
    <View style={styles.container}>
      {steps.map((step, idx) => {
        const isLast = idx === steps.length - 1;
        const label = t(step.labelKey as any) || step.labelKey;

        return (
          <View key={step.key} style={styles.stepRow}>
            {/* Left Node & Line */}
            <View style={styles.nodeColumn}>
              <View
                style={[
                  styles.nodeCircle,
                  step.isReached && !step.isCurrent && styles.nodeCompleted,
                  step.isCurrent && styles.nodeCurrent,
                ]}
              >
                <Ionicons
                  name={step.isReached && !step.isCurrent ? 'checkmark' : step.icon}
                  size={15}
                  color={step.isReached ? colors.white : colors.textMuted}
                />
              </View>
              {!isLast ? (
                <View
                  style={[
                    styles.verticalLine,
                    step.isReached && steps[idx + 1]?.isReached && styles.verticalLineDone,
                  ]}
                />
              ) : null}
            </View>

            {/* Right Content */}
            <View style={[styles.stepContent, isLast && styles.stepContentLast]}>
              <View style={styles.labelTimeRow}>
                <Text
                  style={[
                    styles.stepLabel,
                    step.isReached && styles.stepLabelReached,
                    step.isCurrent && styles.stepLabelCurrent,
                  ]}
                >
                  {label}
                </Text>
                {step.timestamp ? (
                  <Text style={styles.stepTime}>{step.timestamp}</Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      })}

      {onOpenHelp ? (
        <TouchableOpacity
          style={styles.helpButton}
          onPress={() => onOpenHelp(order)}
          activeOpacity={0.8}
        >
          <Ionicons name="help-buoy-outline" size={16} color={colors.primary} />
          <Text style={styles.helpButtonText}>
            {language === 'sw' ? 'Msaada wa Oda' : 'Order Help'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};
