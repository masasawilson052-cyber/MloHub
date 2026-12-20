import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Modal, View, Text, TouchableOpacity, ScrollView, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useFeeRules } from '../../hooks/useFeeRules';
import { OrderService } from '../../services/OrderService';
import { OrderRepository } from '../../repositories/orders.repository';
import { analytics } from '../../services/analytics';
import { getActiveFeatureFlags } from '../../lib/featureFlags';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { PaymentMethodCode, PaymentTransactionEntity } from '../../types/entities';
import { Order } from '../../types/domain';
import type { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import {
  buildPreviewOrderPricingParams,
  canPlaceCheckoutOrder,
  resolvePreviewDiscountTitle,
  submitOrderWithPriceGuard,
} from '../../utils/checkoutPriceGuard';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { PaymentCheckoutModal } from '../PaymentCheckoutModal';
import { generatePaymentAttemptId } from '../payments/paymentFlow';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { FulfillmentSelector, FulfillmentType } from './FulfillmentSelector';
import { DeliveryMinimumNudge } from './DeliveryMinimumNudge';
import { CheckoutSignInPanel } from './CheckoutSignInPanel';
import { LinkPhoneModal } from '../auth/LinkPhoneModal';
import { usePhoneLoginSwitch } from '../../hooks/usePhoneLoginSwitch';
import { CheckoutErrorBanner } from './CheckoutErrorBanner';
import { useBranchAvailabilityCheck } from '../../hooks/useBranchAvailabilityCheck';
import { translateCheckoutError } from '../../utils/branchOrderErrors';
import { formatTzs } from '../../utils/format';
import { FeeBreakdown } from './FeeBreakdown';
import { OrderConfirmationView } from './OrderConfirmationView';
import { CheckoutAddressSection } from './CheckoutAddressSection';
import { CheckoutItemsList } from './CheckoutItemsList';
import { CheckoutPaymentMethodSection } from './CheckoutPaymentMethodSection';
import { createOrderReviewStyles } from './orderReviewStyles';
import { useCheckoutDeliveryZones } from '../../hooks/useCheckoutDeliveryZones';
import { useOrderDeliveryQuote } from '../../hooks/useOrderDeliveryQuote';
import { useCustomerAddressSync } from '../../hooks/useCustomerAddressSync';
import { deliveryMinimumShortfall } from '../../config/platformFees';
import { translate } from '../../i18n/translate';
import { registerBackSheet } from '../../lib/androidBackHandler';
import { buildPinnedAddressLabel, resolveQuoteCoordinates } from '../../lib/pinPickerLogic';
import { PushNotificationService } from '../../services/pushNotifications.service';

export interface OrderReviewModalProps {
  visible: boolean;
  onClose: () => void;
  onOrderConfirmed: (orderId: string) => void;
  isVerifiedRestaurant?: boolean;
}

type CheckoutStep = 'REVIEW' | 'PROCESSING' | 'CONFIRMED';

export const OrderReviewModal: React.FC<OrderReviewModalProps> = ({
  visible,
  onClose,
  onOrderConfirmed,
  isVerifiedRestaurant = false,
}) => {
  const { colors } = useTheme();
  const styles = createOrderReviewStyles(colors);
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const { feeRules } = useFeeRules();

  const {
    items,
    restaurantId,
    restaurantName,
    branchId,
    clearCart,
    getOrderQuote,
    totalItems,
    deliveryPricingMode,
    appliedPromoCode,
    selectedFulfillment,
    setSelectedFulfillment,
  } = useCart();

  const [step, setStep] = useState<CheckoutStep>('REVIEW');
  const [fulfillment, setFulfillment] = useState<FulfillmentType>(selectedFulfillment);
  useEffect(() => {
    setSelectedFulfillment(fulfillment);
  }, [fulfillment, setSelectedFulfillment]);
  const { location: customerLocation, openLocationSelector } = useCustomerLocation();

  const {
    savedAddresses,
    selectedAddressId,
    setSelectedAddressId,
    deliveryAddress,
    setDeliveryAddress,
    destinationCoords,
  } = useCustomerAddressSync({
    visible,
    userId: user?.id,
    initialLocation: user?.location || '',
    customerLocation,
  });

  const [payerPhone, setPayerPhone] = useState(user?.phone || '');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodCode>('MPESA');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string>('');
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState<string>('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [serverPreview, setServerPreview] = useState<ServerOrderPricingPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showSignInPanel, setShowSignInPanel] = useState(false);
  const [showLinkPhoneModal, setShowLinkPhoneModal] = useState(false);
  const { phoneLoginEnabled } = usePhoneLoginSwitch();
  const [pinnedCoords, setPinnedCoords] = useState<{ latitude: number; longitude: number; landmark?: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    return registerBackSheet(onClose);
  }, [visible, onClose]);

  // Double-tap & idempotency defense
  const { isOnline } = useNetworkStatus();
  const isSubmittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const paymentAttemptIdRef = useRef<string>(generatePaymentAttemptId());
  const cartSignature = useMemo(
    () =>
      `${restaurantId || ''}:${branchId || ''}:${fulfillment}:${items
        .map((i) => `${i.dishId}x${i.quantity}`)
        .sort()
        .join(',')}`,
    [restaurantId, branchId, fulfillment, items]
  );
  const orderIdempotencyKeyRef = useRef<string>(`ord_${generatePaymentAttemptId()}`);
  const lastCartSignatureRef = useRef<string>(cartSignature);
  useEffect(() => {
    if (lastCartSignatureRef.current !== cartSignature) {
      lastCartSignatureRef.current = cartSignature;
      orderIdempotencyKeyRef.current = `ord_${generatePaymentAttemptId()}`;
      setCreatedOrder(null);
    }
  }, [cartSignature]);

  const effectiveBranchId = branchId || (items.length > 0 ? items[0].branchId : null);
  const checkoutLang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const branchAvailability = useBranchAvailabilityCheck({
    visible,
    branchId: effectiveBranchId,
    restaurantName,
    fulfillmentType: fulfillment,
    language: checkoutLang,
  });

  // Load branch delivery zones
  const {
    deliveryZones,
    isLoadingZones,
    selectedDeliveryZone,
    setSelectedDeliveryZone,
  } = useCheckoutDeliveryZones({
    visible,
    fulfillment,
    effectiveBranchId,
    serviceAreaName: customerLocation.serviceAreaName,
  });

  useEffect(() => {
    if (user?.phone && !payerPhone) {
      setPayerPhone(user.phone);
    }
  }, [user]);

  const effectiveDestinationCoords = useMemo(
    () => resolveQuoteCoordinates({ pinnedCoords, fallbackCoords: destinationCoords }),
    [pinnedCoords, destinationCoords]
  );

  // Debounced route-based delivery quote calculation
  const {
    deliveryQuote,
    isLoadingQuote,
    quoteError,
    isOutsideDeliveryRange,
  } = useOrderDeliveryQuote({
    visible,
    fulfillment,
    effectiveBranchId,
    destinationCoords: effectiveDestinationCoords,
  });

  const currentQuote = useMemo(() => {
    let fee = 0;
    if (fulfillment === 'Delivery') {
      if (deliveryQuote) {
        fee = deliveryQuote.deliveryFeeTzs;
      } else if (selectedDeliveryZone) {
        fee = selectedDeliveryZone.feeTzs;
      }
    }
    return getOrderQuote(fulfillment, fee);
  }, [getOrderQuote, fulfillment, deliveryQuote, selectedDeliveryZone]);

  const previewParams = useMemo(() => {
    if (!effectiveBranchId || items.length === 0) return null;
    return buildPreviewOrderPricingParams({
      branchId: effectiveBranchId,
      items,
      fulfillment,
      deliveryQuoteId: deliveryQuote?.id ?? null,
      deliveryZoneId: selectedDeliveryZone?.id ?? null,
      paymentMethod: selectedMethod,
      appliedPromoCode,
    });
  }, [
    effectiveBranchId,
    items,
    fulfillment,
    deliveryQuote?.id,
    selectedDeliveryZone?.id,
    selectedMethod,
    appliedPromoCode,
  ]);

  useEffect(() => {
    let active = true;
    if (!visible || !previewParams) {
      setServerPreview(null);
      setPreviewError(null);
      setIsPreviewLoading(false);
      return;
    }
    setIsPreviewLoading(true);
    setPreviewError(null);
    OrderRepository.previewOrderPricing(previewParams)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setServerPreview(null);
          setPreviewError(t('orderFailed'));
          return;
        }
        setServerPreview(res);
        setPreviewError(null);
      })
      .catch(() => {
        if (!active) return;
        setServerPreview(null);
        setPreviewError(t('orderFailed'));
      })
      .finally(() => {
        if (active) setIsPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, previewParams, t]);

  const displaySubtotal = serverPreview?.subtotalTzs ?? currentQuote.subtotalTzs;
  const displayServiceFee = serverPreview?.serviceFeeTzs ?? currentQuote.serviceFeeTzs;
  const displayDeliveryFee = serverPreview
    ? serverPreview.deliveryFeeTzs
    : fulfillment === 'Delivery'
    ? (deliveryQuote || selectedDeliveryZone ? currentQuote.deliveryFeeTzs : undefined)
    : 0;
  const displayDiscount = serverPreview?.discountTzs ?? 0;
  const displayTotal = serverPreview?.totalTzs ?? currentQuote.totalTzs;
  const discountTitle = resolvePreviewDiscountTitle(serverPreview, language);

  // Delivery shortfall calculation using config/platformFees.ts
  const deliveryShortfall = useMemo(() => {
    if (fulfillment !== 'Delivery') return 0;
    return deliveryMinimumShortfall(
      displaySubtotal,
      feeRules,
      selectedDeliveryZone?.minimumOrderTzs
    );
  }, [fulfillment, displaySubtotal, feeRules, selectedDeliveryZone]);

  const isDeliveryUnderMinimum = fulfillment === 'Delivery' && deliveryShortfall > 0;

  if (!visible) return null;

  const handleProceedToPayment = async () => {
    setCheckoutError(null);

    // 0. Network guard (never fail silently while offline)
    if (!isOnline) {
      setCheckoutError(
        translate("customer.orderReview.noInternetConnectionReconnect", checkoutLang)
      );
      return;
    }

    // 1. Authenticated user required before order placement
    if (!user?.id) {
      setShowSignInPanel(true);
      return;
    }

    // 1b. Verified phone required on the customer account (payer phone can still differ)
    if (phoneLoginEnabled && !(user as any)?.isPhoneVerified) {
      setShowLinkPhoneModal(true);
      return;
    }

    if (!effectiveBranchId) {
      setCheckoutError(t('branchRequired'));
      return;
    }

    if (branchAvailability.isUnavailable && branchAvailability.unavailableMessage) {
      setCheckoutError(branchAvailability.unavailableMessage);
      return;
    }

    // 2. Minimum order verification
    if (isDeliveryUnderMinimum) {
      setCheckoutError(t('deliveryMinimumNotMet'));
      return;
    }

    // 3. Delivery constraints
    if (fulfillment === 'Delivery') {
      if (isOutsideDeliveryRange) {
        setCheckoutError(quoteError || t('deliveryRangeExceeded'));
        return;
      }
      if (!deliveryAddress.trim()) {
        setCheckoutError(t('deliveryAddressRequired'));
        return;
      }
      if (!deliveryQuote && !selectedDeliveryZone) {
        setCheckoutError(t('deliveryAddressRequired'));
        return;
      }
    }

    if (!payerPhone.trim()) {
      setCheckoutError(t('phoneRequired'));
      return;
    }

    if (!serverPreview || !previewParams || isPreviewLoading || previewError) {
      setCheckoutError(previewError || t('orderFailed'));
      return;
    }

    // Double-tap protection: check in-flight submission ref
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    // If an order was already created for this checkout attempt, reuse it directly
    if (createdOrder) {
      setIsSubmitting(false);
      isSubmittingRef.current = false;
      setShowPaymentModal(true);
      return;
    }

    setStep('PROCESSING');
    analytics.track(
      'order_submit',
      {
        restaurant_id: restaurantId || undefined,
        fulfillment_type: fulfillment,
        method_code: selectedMethod,
        idempotency_key: orderIdempotencyKeyRef.current,
        flags: getActiveFeatureFlags(),
      },
      { restaurantId: restaurantId || null }
    );

    try {
      const guardResult = await submitOrderWithPriceGuard({
        dto: {
          userId: user.id,
          customerName: user.fullName,
          customerPhone: payerPhone.trim(),
          restaurantId: restaurantId || '',
          branchId: effectiveBranchId,
          items: items.map((it) => ({
            menuItemId: it.dishId,
            name: it.dishName,
            unitPriceTzs: it.priceTzs,
            quantity: it.quantity,
            totalPriceTzs: it.priceTzs * it.quantity,
            selected_modifiers: it.rpcModifiersPayload || null,
            selectedModifiers: it.selectedModifiers || null,
            special_instructions: it.notes || undefined,
          })),
          diningOption: fulfillment,
          deliveryAddress: fulfillment === 'Delivery' ? deliveryAddress.trim() : undefined,
          deliveryQuoteId: fulfillment === 'Delivery' ? deliveryQuote?.id : undefined,
          deliveryZoneId: fulfillment === 'Delivery' ? selectedDeliveryZone?.id : undefined,
          specialInstructions: items.map((it) => it.notes).filter(Boolean).join('; ') || undefined,
          idempotencyKey: orderIdempotencyKeyRef.current,
          expectedTotalTzs: serverPreview.totalTzs,
          promotionCode: appliedPromoCode,
        },
        previewParams,
        submitOrder: (dto) => OrderService.submitStandardMenuOrder(dto),
        previewOrderPricing: (params) => OrderRepository.previewOrderPricing(params),
      });

      if (guardResult.ok && guardResult.order) {
        const order = guardResult.order;
        setCreatedOrder(order);
        setConfirmedOrderId(order.id);
        setConfirmedOrderNumber(order.orderNumber || order.id);
        setStep('REVIEW');
        setShowPaymentModal(true);
        return;
      }

      if (guardResult.priceChangedNewTotal !== undefined) {
        if (guardResult.refreshedPreview) {
          setServerPreview(guardResult.refreshedPreview);
        }
        setStep('REVIEW');
        setCheckoutError(
          t('checkoutPriceChanged').replace('{total}', formatTzs(guardResult.priceChangedNewTotal))
        );
        return;
      }

      const err = guardResult.error;
      // After a network timeout, check if the server actually created the order before allowing retry
      if (user?.id && orderIdempotencyKeyRef.current) {
        const recovered = await OrderRepository.findOrderByIdempotencyKey(
          user.id,
          orderIdempotencyKeyRef.current
        );
        if (recovered) {
          setCreatedOrder(recovered);
          setConfirmedOrderId(recovered.id);
          setConfirmedOrderNumber(recovered.orderNumber || recovered.id);
          setStep('REVIEW');
          setShowPaymentModal(true);
          return;
        }
      }
      setStep('REVIEW');
      analytics.track(
        'order_submit_failed',
        {
          error_code: (err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : 'ORDER_SUBMIT_FAILED'),
          flags: getActiveFeatureFlags(),
        },
        { restaurantId: restaurantId || null }
      );
      const friendly = translateCheckoutError(err, restaurantName || undefined, checkoutLang);
      setCheckoutError(friendly || t('orderFailed'));
    } finally {
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handlePaymentVerified = (_payment: PaymentTransactionEntity) => {
    clearCart();
  };

  const handleFlowComplete = (_payment: PaymentTransactionEntity) => {
    setShowPaymentModal(false);
    clearCart();
    setStep('CONFIRMED');
    void PushNotificationService.promptPushPermissionsAfterPayment(language);
  };

  const handlePaymentClose = () => {
    setShowPaymentModal(false);
    paymentAttemptIdRef.current = generatePaymentAttemptId();
    setCheckoutError(t('paymentIncomplete'));
  };

  const handleFinish = () => {
    onOrderConfirmed(confirmedOrderId);
    setStep('REVIEW');
    setCreatedOrder(null);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>
              {step === 'CONFIRMED' ? t('checkoutConfirmedTitle') : t('checkoutReviewTitle')}
            </Text>
            {step !== 'PROCESSING' ? (
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel="Close checkout"
              >
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {step === 'REVIEW' && (
            <ScrollView
              style={styles.scrollArea}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Inline Error Banner (shows friendly paused/closed branch banner when unavailable) */}
              <CheckoutErrorBanner
                colors={colors}
                message={checkoutError || branchAvailability.unavailableMessage}
                variant={!checkoutError && branchAvailability.isUnavailable ? 'warning' : 'error'}
                onDismiss={checkoutError ? () => setCheckoutError(null) : undefined}
              />

              {/* Inline Sign-In / Quick Sign-Up Panel */}
              {showSignInPanel && !user?.id && (
                <CheckoutSignInPanel
                  colors={colors}
                  onSuccess={() => setShowSignInPanel(false)}
                  onCancel={() => setShowSignInPanel(false)}
                />
              )}

              {/* Restaurant Banner */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>{t('checkoutRestaurantSection')}</Text>
                <Text style={styles.restaurantName}>{restaurantName || 'Restaurant'}</Text>
                {isVerifiedRestaurant ? (
                  <Badge label={t('verifiedKitchen')} variant="success" size="sm" style={styles.verifiedBadge} />
                ) : null}
              </View>

              {/* Smart Fulfillment Selector */}
              <View style={styles.sectionCard}>
                <FulfillmentSelector
                  colors={colors}
                  language={language}
                  pricingMode={deliveryPricingMode}
                  deliveryZones={deliveryZones}
                  selectedFulfillment={fulfillment}
                  onSelectFulfillment={setFulfillment}
                  disabled={isSubmitting}
                />

                {fulfillment === 'Delivery' && (
                  <>
                    {/* Delivery Minimum Nudge */}
                    <DeliveryMinimumNudge
                      colors={colors}
                      language={language}
                      subtotalTzs={displaySubtotal}
                      feeRules={feeRules}
                      zoneMinimumTzs={selectedDeliveryZone?.minimumOrderTzs}
                      takeawayAvailable={true}
                      onBackToMenu={onClose}
                      onSwitchToTakeaway={() => setFulfillment('Takeaway')}
                    />

                    <CheckoutAddressSection
                      colors={colors}
                      customerLocation={customerLocation}
                      openLocationSelector={openLocationSelector}
                      savedAddresses={savedAddresses}
                      selectedAddressId={selectedAddressId}
                      onSelectSavedAddress={(addr) => {
                        setSelectedAddressId(addr.id);
                        setPinnedCoords(null);
                        setDeliveryAddress(
                          `${addr.streetAddress}${addr.deliveryInstructions ? ` (${addr.deliveryInstructions})` : ''}${addr.areaName ? `, ${addr.areaName}` : ''}`
                        );
                      }}
                      deliveryAddress={deliveryAddress}
                      onChangeDeliveryAddress={(txt) => {
                        setDeliveryAddress(txt);
                        setSelectedAddressId(null);
                      }}
                      isLoadingQuote={isLoadingQuote}
                      isOutsideDeliveryRange={isOutsideDeliveryRange}
                      quoteError={quoteError}
                      deliveryQuote={deliveryQuote}
                      destinationCoords={effectiveDestinationCoords}
                      onPinLocationSave={(coords) => {
                        setPinnedCoords(coords);
                        setSelectedAddressId(null);
                        setDeliveryAddress((prev) => buildPinnedAddressLabel(prev, coords.landmark));
                      }}
                      deliveryPricingMode={deliveryPricingMode}
                      deliveryZones={deliveryZones}
                      isLoadingZones={isLoadingZones}
                      selectedDeliveryZone={selectedDeliveryZone}
                      onSelectDeliveryZone={setSelectedDeliveryZone}
                    />
                  </>
                )}
              </View>

              {/* Items Summary */}
              <CheckoutItemsList
                colors={colors}
                items={items}
                totalItems={totalItems}
              />

              {/* Payment Methods */}
              <CheckoutPaymentMethodSection
                colors={colors}
                selectedMethod={selectedMethod}
                onSelectMethod={setSelectedMethod}
                payerPhone={payerPhone}
                onChangePayerPhone={setPayerPhone}
              />

              {/* Bill Breakdown */}
              <View style={styles.billCard}>
                {isPreviewLoading && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                    <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 8 }} />
                  </View>
                )}
                {previewError ? (
                  <CheckoutErrorBanner colors={colors} message={previewError} variant="warning" />
                ) : null}
                <FeeBreakdown
                  subtotalTzs={displaySubtotal}
                  deliveryFeeTzs={displayDeliveryFee}
                  serviceFeeTzs={displayServiceFee}
                  discountTzs={displayDiscount}
                  discountTitle={discountTitle}
                  totalTzs={displayTotal}
                  fulfillmentType={fulfillment}
                  showDisclaimer={true}
                  disclaimerText={t('checkoutPricingDisclaimer')}
                />
              </View>
            </ScrollView>
          )}

          {step === 'PROCESSING' && (
            <View style={styles.processingContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.processingTitle}>{t('checkoutCreatingOrder')}</Text>
              <Text style={styles.processingSub}>
                {t('checkoutSecuringOrder').replace('{restaurant}', restaurantName || 'the kitchen')}
              </Text>
            </View>
          )}

          {step === 'CONFIRMED' && (
            <OrderConfirmationView
              orderNumber={confirmedOrderNumber || confirmedOrderId}
              restaurantName={restaurantName || 'Restaurant'}
              items={items.map((it) => ({
                dishName: it.dishName, quantity: it.quantity, priceTzs: it.priceTzs, selectedModifiers: it.selectedModifiers,
              }))}
              foodSubtotalTzs={createdOrder?.subtotalTzs ?? displaySubtotal}
              deliveryFeeTzs={createdOrder?.deliveryFeeTzs ?? (displayDeliveryFee ?? 0)}
              serviceFeeTzs={createdOrder?.serviceFeeTzs ?? displayServiceFee}
              totalPaidTzs={createdOrder?.totalTzs ?? displayTotal}
              fulfillmentType={fulfillment}
              estimatedPrepMinutes={createdOrder?.estimatedPrepMinutes ?? null}
              estimatedDeliveryMinutes={deliveryQuote?.durationSeconds ? Math.ceil(deliveryQuote.durationSeconds / 60) : selectedDeliveryZone?.estimatedDeliveryMinutes ?? null}
              status="ACCEPTED"
              onTrackOrder={handleFinish}
              onHome={onClose}
            />
          )}

          {/* Footer Actions */}
          {step === 'REVIEW' && (
            <View style={styles.footer}>
              <Button
                title={
                  !isOnline
                    ? translate("customer.orderReview.offlineReconnectToPlace", checkoutLang)
                    : isDeliveryUnderMinimum
                    ? `${t('deliveryMinimumNotMet')}`
                    : `${t('checkoutContinuePayment')} (${formatItemCount(totalItems, language)})`
                }
                onPress={handleProceedToPayment}
                variant="primary"
                size="lg"
                fullWidth={true}
                disabled={!canPlaceCheckoutOrder({
                  isOnline,
                  isSubmitting,
                  isDeliveryUnderMinimum,
                  isPreviewLoading,
                  previewError,
                  serverPreview,
                })}
              />
            </View>
          )}
        </View>
      </View>

      {createdOrder && (
        <PaymentCheckoutModal
          visible={showPaymentModal}
          onClose={handlePaymentClose}
          onPaymentVerified={handlePaymentVerified}
          onFlowComplete={handleFlowComplete}
          restaurantName={restaurantName || 'Restaurant'}
          restaurantId={createdOrder.restaurantId}
          orderId={createdOrder.id}
          amountTzs={createdOrder.subtotalTzs}
          deliveryFee={createdOrder.deliveryFeeTzs}
          serviceFee={createdOrder.serviceFeeTzs}
          totalTzs={createdOrder.totalTzs}
          initialMethodCode={selectedMethod}
          initialPhone={payerPhone}
        />
      )}
      <LinkPhoneModal
        visible={showLinkPhoneModal}
        allowSkip
        noticeText={t('phoneLinkCheckoutNotice')}
        onSuccess={() => setShowLinkPhoneModal(false)}
        onDismiss={() => setShowLinkPhoneModal(false)}
      />
    </Modal>
  );
};
