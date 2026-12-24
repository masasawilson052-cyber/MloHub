import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useBranchAvailabilityCheck } from '../../hooks/useBranchAvailabilityCheck';
import { useCheckoutDeliveryZones } from '../../hooks/useCheckoutDeliveryZones';
import { useCustomerAddressSync } from '../../hooks/useCustomerAddressSync';
import { useFeeRules } from '../../hooks/useFeeRules';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useOrderDeliveryQuote } from '../../hooks/useOrderDeliveryQuote';
import { usePhoneLoginSwitch } from '../../hooks/usePhoneLoginSwitch';
import { getActiveFeatureFlags } from '../../lib/featureFlags';
import { resolveQuoteCoordinates } from '../../lib/pinPickerLogic';
import { OrderRepository } from '../../repositories/orders.repository';
import { PaymentRepository } from '../../repositories/payments.repository';
import {
  PaymentNumbersRepository,
  SavedPaymentNumber,
  pickCheckoutPaymentNumber,
} from '../../repositories/paymentNumbers.repository';
import { analytics } from '../../services/analytics';
import { OrderService } from '../../services/OrderService';
import { deliveryMinimumShortfall } from '../../config/platformFees';
import { Order } from '../../types/domain';
import { PaymentMethodCode } from '../../types/entities';
import { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { translateCheckoutError } from '../../utils/branchOrderErrors';
import {
  buildPreviewOrderPricingParams,
  checkoutBlockReason,
  isOrderPricingError,
  mapOrderPricingErrorToMessage,
  submitOrderWithPriceGuard,
} from '../../utils/checkoutPriceGuard';
import { formatMoney } from '../../utils/format';
import { isValidTanzaniaPhone } from '../../utils/phone';
import { generatePaymentAttemptId } from '../payment/paymentFlow';
import { chooseCheckoutLayout } from './chooseCheckoutLayout';
import type { DropoffPreference } from './DropoffChoice';

export function useCheckoutState() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { feeRules } = useFeeRules();
  const { isOnline } = useNetworkStatus();
  const { phoneLoginEnabled } = usePhoneLoginSwitch();
  const { location: customerLocation, openLocationSelector } = useCustomerLocation();
  const {
    items, restaurantId, restaurantName, branchId, branchName, clearCart,
    deliveryPricingMode, appliedPromoCode, selectedFulfillment, wantsUtensils,
  } = useCart();

  const [payerPhone, setPayerPhone] = useState(user?.phone || '');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodCode>('MPESA');
  const [usedLastTime, setUsedLastTime] = useState(false);
  const [savedNumbers, setSavedNumbers] = useState<SavedPaymentNumber[]>([]);
  const [completedOrdersCount, setCompletedOrdersCount] = useState(0);
  const [landmark, setLandmark] = useState('');
  const [dropoffPreference, setDropoffPreference] = useState<DropoffPreference>('HAND_TO_ME');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showLinkPhoneModal, setShowLinkPhoneModal] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [serverPreview, setServerPreview] = useState<ServerOrderPricingPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const idempotencyKeyRef = useRef(generatePaymentAttemptId());

  const effectiveBranchId = branchId || items[0]?.branchId || null;
  const isPickup = selectedFulfillment !== 'Delivery';
  const lang = language === 'sw' ? 'sw' : 'en';

  const {
    savedAddresses, selectedAddressId, setSelectedAddressId,
    deliveryAddress, setDeliveryAddress, destinationCoords, setDestinationCoords,
  } = useCustomerAddressSync({
    visible: items.length > 0,
    userId: user?.id,
    initialLocation: user?.location || '',
    customerLocation,
  }) as any;

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    Promise.all([
      OrderRepository.listOrdersForCustomer(user.id).catch(() => []),
      PaymentRepository.listByCustomer(user.id).catch(() => []),
      PaymentNumbersRepository.list().catch(() => []),
    ]).then(([orders, payments, numbers]) => {
      if (!active) return;
      setCompletedOrdersCount(orders.filter((o) => o.status === 'COMPLETED').length);
      setSavedNumbers(numbers);
      const paid = payments.find((p) => ['PAID', 'SUCCEEDED', 'COMPLETED'].includes(String(p.status)));
      const initialMethod = (paid?.paymentMethod as PaymentMethodCode) || 'MPESA';
      if (paid?.paymentMethod) setSelectedMethod(initialMethod);
      const picked = pickCheckoutPaymentNumber({
        savedNumbers: numbers,
        selectedMethod: initialMethod,
        lastPaymentPhone: paid?.phoneNumber,
        profilePhone: user.phone,
      });
      setPayerPhone(picked.phone);
      setUsedLastTime(picked.usedLastTime);
    });
    return () => { active = false; };
  }, [user?.id, user?.phone]);

  useEffect(() => {
    if (savedNumbers.length === 0) return;
    const picked = pickCheckoutPaymentNumber({
      savedNumbers,
      selectedMethod,
      profilePhone: user?.phone,
    });
    if (picked.phone) {
      setPayerPhone(picked.phone);
      setUsedLastTime(picked.usedLastTime);
    }
  }, [selectedMethod, savedNumbers, user?.phone]);

  const { deliveryZones, selectedDeliveryZone, setSelectedDeliveryZone } = useCheckoutDeliveryZones({
    visible: items.length > 0,
    fulfillment: selectedFulfillment,
    effectiveBranchId,
    serviceAreaName: customerLocation.serviceAreaName,
  });

  const quoteCoords = useMemo(
    () =>
      resolveQuoteCoordinates({
        pinnedCoords: destinationCoords,
        fallbackCoords:
          customerLocation.latitude != null && customerLocation.longitude != null
            ? { latitude: customerLocation.latitude, longitude: customerLocation.longitude }
            : null,
      }),
    [destinationCoords, customerLocation.latitude, customerLocation.longitude]
  );

  const { deliveryQuote, isOutsideDeliveryRange, quoteError } = useOrderDeliveryQuote({
    visible: items.length > 0 && !isPickup,
    fulfillment: selectedFulfillment,
    effectiveBranchId,
    destinationCoords: quoteCoords,
  });

  const branchAvailability = useBranchAvailabilityCheck({
    visible: items.length > 0,
    branchId: effectiveBranchId,
    restaurantName,
    fulfillmentType: selectedFulfillment,
    language: lang,
  });

  const previewParams = useMemo(() => {
    if (!effectiveBranchId || items.length === 0) return null;
    return buildPreviewOrderPricingParams({
      branchId: effectiveBranchId,
      items,
      fulfillment: selectedFulfillment,
      deliveryQuoteId: deliveryQuote?.id ?? null,
      deliveryZoneId: selectedDeliveryZone?.id ?? null,
      paymentMethod: selectedMethod,
      appliedPromoCode,
    });
  }, [effectiveBranchId, items, selectedFulfillment, deliveryQuote?.id, selectedDeliveryZone?.id, selectedMethod, appliedPromoCode]);

  useEffect(() => {
    if (!previewParams) {
      setServerPreview(null);
      return;
    }
    let active = true;
    setIsPreviewLoading(true);
    setPreviewError(null);
    OrderRepository.previewOrderPricing(previewParams)
      .then((res) => {
        if (!active) return;
        if (isOrderPricingError(res)) {
          setServerPreview(null);
          setPreviewError(mapOrderPricingErrorToMessage(res.errorCode, t));
          return;
        }
        setServerPreview(res);
      })
      .catch((err: any) => { if (active) { setServerPreview(null); setPreviewError(err?.message || t('cartBlockPreviewError')); } })
      .finally(() => { if (active) setIsPreviewLoading(false); });
    return () => { active = false; };
  }, [previewParams, t]);

  const layoutMode = chooseCheckoutLayout({
    completedOrdersCount,
    hasSavedAddress: savedAddresses.length > 0,
    hasSavedPaymentNumber: Boolean(payerPhone.trim()),
  });

  const subtotalTzs = serverPreview?.subtotalTzs ?? items.reduce((acc, i) => acc + i.priceTzs * i.quantity, 0);
  const shortfall = !isPickup ? deliveryMinimumShortfall(subtotalTzs, feeRules, selectedDeliveryZone?.minimumOrderTzs) : 0;

  const blockCode = checkoutBlockReason({
    isEmpty: items.length === 0,
    isOnline,
    isSubmitting,
    isClosed: branchAvailability.isUnavailable,
    isDeliveryUnderMinimum: shortfall > 0,
    isPreviewLoading,
    previewError,
    serverPreview,
  });

  const disabledReason = useMemo(() => {
    if (blockCode === 'OFFLINE') return t('checkoutBlockOffline');
    if (blockCode === 'CLOSED') return t('checkoutBlockClosed', { name: restaurantName || '' });
    if (blockCode === 'BELOW_MINIMUM') return t('checkoutBlockMinOrder', { amount: formatMoney(shortfall) });
    if (blockCode === 'PREVIEW_LOADING') return t('checkoutBlockUpdating');
    if (blockCode === 'PREVIEW_ERROR') return previewError || t('cartBlockPreviewError');
    if (!isPickup && !deliveryAddress.trim()) return t('checkoutBlockChooseAddress');
    if (selectedMethod !== 'CASH_ON_DELIVERY' && !isValidTanzaniaPhone(payerPhone.trim())) {
      return t('checkoutBlockEnterPhone', { method: selectedMethod });
    }
    return null;
  }, [blockCode, t, restaurantName, shortfall, previewError, isPickup, deliveryAddress, selectedMethod, payerPhone]);

  const handlePayPress = useCallback(async (onCashOrderCreated: (_orderId: string) => void) => {
    if (!user?.id) return;
    if (phoneLoginEnabled && !(user as any)?.isPhoneVerified) {
      setShowLinkPhoneModal(true);
      return;
    }
    if (disabledReason || !effectiveBranchId || !previewParams || !serverPreview) return;
    if (isSubmittingRef.current) return;

    if (createdOrder) {
      if (selectedMethod === 'CASH_ON_DELIVERY') {
        clearCart();
        onCashOrderCreated(createdOrder.id);
      } else {
        setShowPaymentModal(true);
      }
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setCheckoutError(null);

    analytics.track('order_submit', {
      restaurant_id: restaurantId || undefined,
      fulfillment_type: selectedFulfillment,
      method_code: selectedMethod,
      idempotency_key: idempotencyKeyRef.current,
      flags: getActiveFeatureFlags(),
    }, { restaurantId: restaurantId || null });

    try {
      const freshRaw = await OrderRepository.previewOrderPricing(previewParams);
      const freshPreview = freshRaw && !isOrderPricingError(freshRaw) ? freshRaw : null;
      if (freshPreview && freshPreview.totalTzs !== serverPreview.totalTzs) {
        setServerPreview(freshPreview);
        setCheckoutError(t('checkoutPriceChangedNotice', { total: formatMoney(freshPreview.totalTzs) }));
        return;
      }

      const combinedNotes = [landmark.trim(), ...items.map((it) => it.notes).filter(Boolean)].filter(Boolean).join('; ');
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
          diningOption: selectedFulfillment,
          deliveryAddress: !isPickup ? deliveryAddress.trim() : undefined,
          deliveryQuoteId: !isPickup ? deliveryQuote?.id : undefined,
          deliveryZoneId: !isPickup ? selectedDeliveryZone?.id : undefined,
          specialInstructions: combinedNotes || undefined,
          idempotencyKey: idempotencyKeyRef.current,
          expectedTotalTzs: serverPreview.totalTzs,
          promotionCode: appliedPromoCode,
          dropoffPreference: !isPickup ? dropoffPreference : null,
          wantsUtensils,
        },
        previewParams,
        submitOrder: (dto) => OrderService.submitStandardMenuOrder(dto),
        previewOrderPricing: async (params) => {
          const r = await OrderRepository.previewOrderPricing(params);
          return r && !isOrderPricingError(r) ? r : null;
        },
      });

      if (guardResult.ok && guardResult.order) {
        setCreatedOrder(guardResult.order);
        if (selectedMethod === 'CASH_ON_DELIVERY') {
          clearCart();
          onCashOrderCreated(guardResult.order.id);
        } else {
          setShowPaymentModal(true);
        }
        return;
      }

      if (guardResult.priceChangedNewTotal !== undefined) {
        if (guardResult.refreshedPreview) setServerPreview(guardResult.refreshedPreview);
        setCheckoutError(t('checkoutPriceChangedNotice', { total: formatMoney(guardResult.priceChangedNewTotal) }));
      } else {
        setCheckoutError(translateCheckoutError(guardResult.error, restaurantName || undefined, lang));
      }
    } catch (err) {
      setCheckoutError(translateCheckoutError(err, restaurantName || undefined, lang));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    user, phoneLoginEnabled, disabledReason, effectiveBranchId, previewParams, serverPreview,
    createdOrder, selectedMethod, clearCart, restaurantId, selectedFulfillment, t, landmark,
    items, payerPhone, isPickup, deliveryAddress, deliveryQuote?.id, selectedDeliveryZone?.id,
    appliedPromoCode, dropoffPreference, wantsUtensils, lang,
  ]);

  return {
    user, items, restaurantId, restaurantName, branchName, effectiveBranchId, isPickup,
    customerLocation, openLocationSelector, savedAddresses, selectedAddressId, setSelectedAddressId,
    deliveryAddress, setDeliveryAddress, destinationCoords, setDestinationCoords,
    landmark, setLandmark, dropoffPreference, setDropoffPreference,
    deliveryPricingMode, deliveryZones, selectedDeliveryZone, setSelectedDeliveryZone,
    quoteError, isOutsideDeliveryRange, payerPhone, setPayerPhone,
    selectedMethod, setSelectedMethod, usedLastTime, serverPreview, isPreviewLoading,
    layoutMode, disabledReason, checkoutError, isSubmitting,
    createdOrder, showPaymentModal, setShowPaymentModal, showLinkPhoneModal, setShowLinkPhoneModal,
    clearCart, handlePayPress,
  };
}
