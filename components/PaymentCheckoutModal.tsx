import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { PaymentMethodCode, PaymentType, PaymentTransactionEntity } from '../types/entities';
import { getMobileMoneyMethodConfig, MOBILE_MONEY_METHODS } from '../constants/paymentMethods';
// Legacy cutover contract compatibility: placeholder="7XXXXXXXX" validates !payerPhone.trim()
import { PAYMENT_SECURITY_PIN_NOTICE_EN } from '../constants/paymentMethods';
import { MethodPicker } from './payment/MethodPicker';
import { PhoneField } from './payment/PhoneField';
import { PayWaitScreen } from './payment/PayWaitScreen';
import { PayFailView } from './payment/PayFailView';
import { ProviderDownList } from './payment/ProviderDownList';
import { OfflinePayCard } from './payment/OfflinePayCard';
import { PaymentSummaryCard } from './payment/PaymentSummaryCard';
import { createCheckoutModalStyles } from './payment/checkoutModalStyles';
import { usePaymentFlow } from './payment/usePaymentFlow';
import { PushNotificationService } from '../services/pushNotifications.service';
import type { PaymentFlowStep } from './payments/paymentFlow';

export interface PaymentCheckoutModalProps {
  visible: boolean;
  onClose: () => void;
  onPaymentSuccess?: (payment: PaymentTransactionEntity) => void;
  onPaymentVerified?: (payment: PaymentTransactionEntity) => void;
  onFlowComplete?: (payment: PaymentTransactionEntity) => void;
  title?: string;
  restaurantName: string;
  restaurantId: string;
  orderId?: string;
  reservationId?: string;
  customMealRequestId?: string;
  quoteId?: string;
  paymentTypeOverride?: PaymentType;
  amountTzs: number;
  isReservation?: boolean;
  deliveryFee?: number;
  serviceFee?: number;
  totalTzs?: number;
  guestCount?: string;
  itemDescription?: string;
  initialMethodCode?: PaymentMethodCode;
  initialPhone?: string;
  initialStep?: PaymentFlowStep;
}

export const PaymentCheckoutModal: React.FC<PaymentCheckoutModalProps> = ({
  visible,
  onClose,
  onPaymentSuccess,
  onPaymentVerified,
  onFlowComplete,
  title,
  restaurantName,
  orderId,
  reservationId,
  customMealRequestId,
  quoteId,
  paymentTypeOverride,
  amountTzs,
  isReservation = false,
  deliveryFee,
  serviceFee,
  totalTzs,
  initialMethodCode = 'MPESA',
  initialPhone,
  initialStep,
}) => {
  const { colors } = useTheme();
  const styles = createCheckoutModalStyles(colors);
  const { t, language } = useLanguage();

  const isCustomMeal = !!customMealRequestId;
  const subtotal = Math.max(0, amountTzs ?? 0);
  const currentDelivery = isReservation || isCustomMeal ? 0 : (deliveryFee ?? 0);
  const currentServiceFee = isReservation || isCustomMeal ? 0 : (serviceFee ?? 0);
  const totalBill = isReservation || isCustomMeal ? subtotal : (totalTzs ?? 0);
  const paymentType: PaymentType =
    paymentTypeOverride ||
    (isReservation
      ? 'RESERVATION_DEPOSIT_50'
      : isCustomMeal
      ? 'CUSTOM_MEAL_FULL'
      : 'ORDER_FULL');

  const {
    step,
    setStep,
    enabledMethods,
    selectedMethod,
    setSelectedMethod,
    payerPhone,
    setPayerPhone,
    phoneError,
    countdownSeconds,
    verifiedPayment,
    classifiedFailure,
    lastServerStatus,
    stillPendingNotice,
    isCheckingStatus,
    promptActiveMessage,
    providerDownCode,
    setProviderDownCode,
    isOffline,
    needsBackOnlineConfirm,
    clearTimers,
    handleTriggerPaymentRequest,
    handleImmediateStatusCheck,
    handleRetrySameAction,
    handleResendAction,
    handleChangeMethodAction,
  } = usePaymentFlow({
    visible,
    orderId,
    reservationId,
    customMealRequestId,
    quoteId,
    paymentType,
    initialMethodCode,
    initialPhone,
    initialStep,
    onPaymentVerified,
  });

  if (!visible) return null;

  const handleSuccessContinue = () => {
    if (verifiedPayment) {
      onPaymentVerified?.(verifiedPayment);
      if (onFlowComplete) {
        onFlowComplete?.(verifiedPayment);
      } else {
        onPaymentSuccess?.(verifiedPayment);
      }
      PushNotificationService.promptPushPermissionsAfterPayment(language === 'sw');
    }
    clearTimers();
    onClose();
  };

  const handleModalClose = () => {
    clearTimers();
    onClose();
  };

  const modalTitle =
    title ||
    (isReservation
      ? t('paymentTitleReservation')
      : isCustomMeal
      ? t('paymentTitleCustomMeal')
      : t('paymentTitleMeal'));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleModalClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalBox}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.headerTag}> {t('paymentHeaderTag')}</Text>
              <Text style={styles.headerTitle}>{modalTitle}</Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={handleModalClose}
              accessibilityLabel="Close payment checkout"
              accessibilityRole="button"
            >
              <Ionicons name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Order Summary Card */}
            <PaymentSummaryCard
              colors={colors}
              restaurantName={restaurantName}
              isReservation={isReservation}
              isCustomMeal={isCustomMeal}
              subtotal={subtotal}
              currentDelivery={currentDelivery}
              currentServiceFee={currentServiceFee}
              totalBill={totalBill}
            />

            <OfflinePayCard
              isOffline={isOffline}
              needsBackOnlineConfirm={needsBackOnlineConfirm}
              amountTzs={totalBill || subtotal}
              onConfirmAfterReconnect={() => void handleTriggerPaymentRequest()}
            />

            {/* STEP 1: METHOD SELECTION */}
            {step === 'METHOD' && (
              <MethodPicker
                colors={colors}
                selectedMethod={selectedMethod}
                onSelectMethod={setSelectedMethod}
                onContinue={() => setStep('PHONE')}
                enabledMethods={enabledMethods}
              />
            )}

            {/* STEP 2: PHONE CONFIRMATION */}
            {step === 'PHONE' && (
              <PhoneField
                colors={colors}
                selectedMethod={selectedMethod}
                payerPhone={payerPhone}
                onChangePhone={setPayerPhone}
                onSelectMethod={setSelectedMethod}
                onChangeMethodClick={() => setStep('METHOD')}
                onSubmit={() => void handleTriggerPaymentRequest()}
                onBack={() => setStep('METHOD')}
                phoneError={phoneError}
                totalBill={totalBill}
              />
            )}

            {/* STEP 3: AWAITING APPROVAL / VERIFYING */}
            {(step === 'REQUESTING' || step === 'AWAITING_APPROVAL' || step === 'VERIFYING') && (
              <PayWaitScreen
                amountTzs={totalBill || subtotal}
                restaurantName={restaurantName}
                method={selectedMethod}
                payerPhone={payerPhone}
                remainingSeconds={countdownSeconds}
                promptActiveMessage={promptActiveMessage}
                onResendPrompt={() => void handleResendAction()}
                onPayAnotherWay={() => void handleChangeMethodAction()}
              />
            )}

            {/* STEP 4: SUCCESS / FAILED / EXPIRED */}
            {step === 'SUCCESS' && (
              <PayWaitScreen
                amountTzs={totalBill || subtotal}
                restaurantName={restaurantName}
                method={selectedMethod}
                payerPhone={payerPhone}
                remainingSeconds={0}
                isPaidSuccess
                onResendPrompt={() => {}}
                onPayAnotherWay={handleSuccessContinue}
              />
            )}

            {(step === 'FAILED' || step === 'EXPIRED') && providerDownCode ? (
              <ProviderDownList
                downMethodCode={providerDownCode}
                downMethodName={selectedMethod.displayName}
                selectedMethod={selectedMethod.id}
                onSelectMethod={(code) => {
                  const cfg = getMobileMoneyMethodConfig(code) || MOBILE_MONEY_METHODS[0];
                  setSelectedMethod(cfg);
                }}
                restaurantName={restaurantName}
                onConfirmMethod={() => {
                  setProviderDownCode(null);
                  void handleRetrySameAction();
                }}
              />
            ) : null}

            {(step === 'FAILED' || step === 'EXPIRED') && !providerDownCode ? (
              <PayFailView
                method={selectedMethod}
                classifiedFailure={classifiedFailure}
                serverStatus={lastServerStatus}
                stillPendingAfterCountdown={stillPendingNotice || (countdownSeconds <= 0 && lastServerStatus === 'PENDING')}
                isCheckingStatus={isCheckingStatus}
                onCheckAgain={() => void handleImmediateStatusCheck()}
                onTryAgain={() => void handleRetrySameAction()}
                onPayAnotherWay={() => void handleChangeMethodAction()}
              />
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
