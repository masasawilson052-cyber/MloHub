import { useState, useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import { PaymentApi, PaymentInitiationResult } from '../../services/api/PaymentApi';
import { PaymentMethodCode, PaymentType, PaymentTransactionEntity } from '../../types/entities';
import {
  MOBILE_MONEY_METHODS,
  MobileMoneyMethodConfig,
  getMobileMoneyMethodConfig,
} from '../../constants/paymentMethods';
import {
  PaymentFlowStep,
  ClassifiedPaymentFailure,
  classifyPaymentFailure,
  generatePaymentAttemptId,
  generatePaymentIdempotencyKey,
} from '../payments/paymentFlow';
import {
  formatAsYouTypeTanzaniaPhone,
  isValidLocalTanzaniaPhone,
  toGatewayTanzaniaPhone,
} from '../../utils/phone';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import {
  computeRemainingSecondsFromCreatedAt,
  PAYMENT_PROMPT_SECONDS,
} from '../../utils/paymentCountdown';
import { markProviderDown } from '../../utils/providerDownStore';

export interface UsePaymentFlowProps {
  visible: boolean;
  orderId?: string;
  reservationId?: string;
  customMealRequestId?: string;
  quoteId?: string;
  paymentType: PaymentType;
  initialMethodCode?: PaymentMethodCode;
  initialPhone?: string;
  initialStep?: PaymentFlowStep;
  onPaymentVerified?: (_payment: PaymentTransactionEntity) => void;
}

export function usePaymentFlow({
  visible,
  orderId,
  reservationId,
  customMealRequestId,
  quoteId,
  paymentType,
  initialMethodCode = 'MPESA',
  initialPhone,
  initialStep,
  onPaymentVerified,
}: UsePaymentFlowProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { isOnline } = useNetworkStatus();

  const [step, setStep] = useState<PaymentFlowStep>('METHOD');
  const [enabledMethods, setEnabledMethods] = useState<PaymentMethodCode[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<MobileMoneyMethodConfig>(
    getMobileMoneyMethodConfig(initialMethodCode) || MOBILE_MONEY_METHODS[0]
  );
  const [payerPhone, setPayerPhone] = useState(
    formatAsYouTypeTanzaniaPhone(initialPhone || user?.phone || '')
  );
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [initiationResult, setInitiationResult] = useState<PaymentInitiationResult | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState(PAYMENT_PROMPT_SECONDS);
  const [classifiedFailure, setClassifiedFailure] = useState<ClassifiedPaymentFailure | null>(null);
  const [lastServerStatus, setLastServerStatus] = useState<string | null>(null);
  const [verifiedPayment, setVerifiedPayment] = useState<PaymentTransactionEntity | null>(null);
  const [stillPendingNotice, setStillPendingNotice] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [promptActiveMessage, setPromptActiveMessage] = useState<string | null>(null);
  const [providerDownCode, setProviderDownCode] = useState<PaymentMethodCode | null>(null);
  const [needsBackOnlineConfirm, setNeedsBackOnlineConfirm] = useState(false);

  const pollIntervalRef = useRef<any>(null);
  const countdownTimerRef = useRef<any>(null);
  const inFlightRequestRef = useRef<boolean>(false);
  const stableIdempotencyKeyRef = useRef<string>('');
  const paymentCreatedAtRef = useRef<string | null>(null);
  const supersedeNextRef = useRef<boolean>(false);
  const interruptedByOfflineRef = useRef<boolean>(false);
  const autoStartedRef = useRef<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    PaymentApi.getEnabledPaymentMethods().then((methods) => {
      if (isMounted && methods && methods.length > 0) setEnabledMethods(methods);
    }).catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const clearTimers = useCallback(() => {
    if (pollIntervalRef.current) { clearInterval(pollIntervalRef.current); pollIntervalRef.current = null; }
    if (countdownTimerRef.current) { clearInterval(countdownTimerRef.current); countdownTimerRef.current = null; }
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    if (interruptedByOfflineRef.current) {
      interruptedByOfflineRef.current = false;
      setNeedsBackOnlineConfirm(true);
    }
  }, [isOnline]);

  const performStatusQuery = useCallback(async (paymentId: string) => {
    try {
      const payment = await PaymentApi.getPaymentStatus(paymentId);
      if (payment?.status) setLastServerStatus(payment.status);
      if (payment?.createdAt && !paymentCreatedAtRef.current) {
        paymentCreatedAtRef.current = payment.createdAt;
      }
      if (payment?.status === 'PAID') {
        clearTimers();
        setVerifiedPayment(payment);
        setStep('SUCCESS');
        onPaymentVerified?.(payment);
        return payment;
      }
      if (payment?.status === 'PROCESSING' && step !== 'VERIFYING') {
        setStep('VERIFYING');
        return payment;
      }
      if (payment?.status === 'FAILED' || payment?.status === 'CANCELLED') {
        clearTimers();
        setStep('FAILED');
        setClassifiedFailure(classifyPaymentFailure(payment.failureReason || 'Payment rejected.', payment.status));
        return payment;
      }
      return payment;
    } catch {
      return null;
    }
  }, [clearTimers, onPaymentVerified, step]);

  const handleTriggerPaymentRequest = useCallback(async (options?: { supersedePending?: boolean }) => {
    if (inFlightRequestRef.current) return;
    if (!isOnline) {
      interruptedByOfflineRef.current = true;
      return;
    }
    if (!payerPhone.trim()) { setPhoneError(t('paymentPhoneEmpty')); return; }
    if (!isValidLocalTanzaniaPhone(payerPhone)) { setPhoneError(t('paymentPhoneInvalid')); return; }
    const gatewayPhone = toGatewayTanzaniaPhone(payerPhone);
    if (!gatewayPhone) { setPhoneError(t('paymentPhoneInvalid')); return; }

    inFlightRequestRef.current = true;
    setPhoneError(null);
    setPromptActiveMessage(null);
    setNeedsBackOnlineConfirm(false);
    setProviderDownCode(null);
    setStep('REQUESTING');

    const shouldSupersede = Boolean(options?.supersedePending || supersedeNextRef.current);
    supersedeNextRef.current = false;

    const targetIdentifier = orderId || reservationId || customMealRequestId || quoteId || `cart_${Date.now()}`;
    if (!stableIdempotencyKeyRef.current || shouldSupersede) {
      const attemptId = generatePaymentAttemptId();
      stableIdempotencyKeyRef.current = generatePaymentIdempotencyKey(user?.id || 'guest', targetIdentifier, attemptId);
    }

    try {
      const res = await PaymentApi.createPayment({
        orderId,
        reservationId,
        customMealRequestId,
        quoteId,
        methodCode: selectedMethod.id,
        paymentType,
        payerPhone: gatewayPhone,
        idempotencyKey: stableIdempotencyKeyRef.current,
        supersedePending: shouldSupersede,
      });

      if (res.errorCode === 'PROMPT_STILL_ACTIVE') {
        setPromptActiveMessage(
          t('payFailPromptActive').replace('{seconds}', String(res.retryAfterSeconds ?? 30))
        );
        setStep('AWAITING_APPROVAL');
        return;
      }

      setInitiationResult(res);
      setLastServerStatus(res.status);

      if (!res.success) {
        if (res.error === 'PAYMENT_ATTEMPT_TERMINAL') stableIdempotencyKeyRef.current = '';
        const failure = classifyPaymentFailure(res.error || 'Payment initiation failed.', 'FAILED');
        if (res.errorCode === 'GATEWAY_UNAVAILABLE' || failure.code === 'PROVIDER_ERROR') {
          markProviderDown(selectedMethod.id);
          setProviderDownCode(selectedMethod.id);
        }
        setStep('FAILED');
        setClassifiedFailure(failure);
        return;
      }

      paymentCreatedAtRef.current = res.createdAt || new Date().toISOString();
      setCountdownSeconds(computeRemainingSecondsFromCreatedAt(paymentCreatedAtRef.current));
      setStep('AWAITING_APPROVAL');
    } catch (err: any) {
      if (initiationResult?.paymentId) {
        const checked = await performStatusQuery(initiationResult.paymentId);
        if (checked?.status === 'PAID' || checked?.status === 'PENDING') return;
      }
      const failure = classifyPaymentFailure(err?.message || 'Payment network error.', 'NETWORK_ERROR');
      if (failure.code === 'PROVIDER_ERROR') {
        markProviderDown(selectedMethod.id);
        setProviderDownCode(selectedMethod.id);
      }
      setStep('FAILED');
      setClassifiedFailure(failure);
    } finally {
      inFlightRequestRef.current = false;
    }
  }, [
    isOnline, payerPhone, t, orderId, reservationId, customMealRequestId, quoteId,
    user?.id, selectedMethod.id, paymentType, initiationResult?.paymentId, performStatusQuery,
  ]);

  useEffect(() => {
    if (visible) {
      setSelectedMethod(getMobileMoneyMethodConfig(initialMethodCode) || MOBILE_MONEY_METHODS[0]);
      setPayerPhone(formatAsYouTypeTanzaniaPhone(initialPhone || user?.phone || ''));
      setPhoneError(null);
      setInitiationResult(null);
      setClassifiedFailure(null);
      setLastServerStatus(null);
      setVerifiedPayment(null);
      setStillPendingNotice(false);
      setPromptActiveMessage(null);
      setProviderDownCode(null);
      autoStartedRef.current = false;

      if ((initialStep === 'REQUESTING' || initialStep === 'AWAITING_APPROVAL') && initialPhone && isValidLocalTanzaniaPhone(initialPhone)) {
        autoStartedRef.current = true;
        setStep('REQUESTING');
      } else {
        setStep('METHOD');
      }
    } else {
      clearTimers();
    }
  }, [visible, initialMethodCode, initialPhone, initialStep, user?.phone, clearTimers]);

  useEffect(() => {
    if (visible && autoStartedRef.current && step === 'REQUESTING' && !inFlightRequestRef.current && !initiationResult) {
      autoStartedRef.current = false;
      void handleTriggerPaymentRequest();
    }
  }, [visible, step, initiationResult, handleTriggerPaymentRequest]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  useEffect(() => {
    const isPollingStep = step === 'AWAITING_APPROVAL' || step === 'VERIFYING';
    if (!visible || !isPollingStep || !initiationResult?.paymentId) return;

    if (step === 'AWAITING_APPROVAL' && !countdownTimerRef.current) {
      setCountdownSeconds(computeRemainingSecondsFromCreatedAt(paymentCreatedAtRef.current));
      countdownTimerRef.current = setInterval(() => {
        setCountdownSeconds(computeRemainingSecondsFromCreatedAt(paymentCreatedAtRef.current));
      }, 1000);
    }

    pollIntervalRef.current = setInterval(() => {
      if (initiationResult?.paymentId) void performStatusQuery(initiationResult.paymentId);
    }, 3200);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && initiationResult?.paymentId) {
        setCountdownSeconds(computeRemainingSecondsFromCreatedAt(paymentCreatedAtRef.current));
        void performStatusQuery(initiationResult.paymentId);
      }
    });

    return () => {
      clearTimers();
      appStateSub.remove();
    };
  }, [step, initiationResult?.paymentId, visible, clearTimers, performStatusQuery]);

  const handleImmediateStatusCheck = async () => {
    if (!initiationResult?.paymentId) return;
    setIsCheckingStatus(true);
    try {
      const payment = await performStatusQuery(initiationResult.paymentId);
      if (payment && payment.status === 'PENDING') {
        setStillPendingNotice(true);
      }
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleRetrySameAction = async () => {
    if (initiationResult?.paymentId) {
      setIsCheckingStatus(true);
      const payment = await performStatusQuery(initiationResult.paymentId);
      setIsCheckingStatus(false);
      if (payment?.status === 'PAID') return;
    }
    await handleTriggerPaymentRequest({ supersedePending: true });
  };

  const handleResendAction = async () => {
    await handleTriggerPaymentRequest({ supersedePending: true });
  };

  const handleChangeMethodAction = async () => {
    if (initiationResult?.paymentId) {
      const payment = await performStatusQuery(initiationResult.paymentId);
      if (payment?.status === 'PAID') return;
      supersedeNextRef.current = true;
    }
    clearTimers();
    setStep('METHOD');
    setClassifiedFailure(null);
    setPromptActiveMessage(null);
  };

  return {
    step, setStep, enabledMethods, selectedMethod, setSelectedMethod,
    payerPhone, setPayerPhone, phoneError, countdownSeconds, initiationResult,
    verifiedPayment, classifiedFailure, lastServerStatus, stillPendingNotice,
    isCheckingStatus, promptActiveMessage, providerDownCode, setProviderDownCode,
    isOffline: !isOnline, needsBackOnlineConfirm, setNeedsBackOnlineConfirm,
    clearTimers, handleTriggerPaymentRequest, handleImmediateStatusCheck,
    handleRetrySameAction, handleResendAction, handleChangeMethodAction,
  };
}
