import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('pay');
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { PaymentScreenSkeleton } from '../../components/ui/ScreenSkeletons';
import { ConnectionNotice } from '../../components/ConnectionNotice';
import { getMobileMoneyMethodConfig, MOBILE_MONEY_METHODS } from '../../constants/paymentMethods';
import { OrderRepository } from '../../repositories/orders.repository';
import { Order } from '../../types/domain';
import { PaymentMethodCode } from '../../types/entities';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../../components/ui';
import { MethodPicker } from '../../components/payment/MethodPicker';
import { OfflinePayCard } from '../../components/payment/OfflinePayCard';
import { PayFailView } from '../../components/payment/PayFailView';
import { PayWaitScreen } from '../../components/payment/PayWaitScreen';
import { PhoneField } from '../../components/payment/PhoneField';
import { ProviderDownList } from '../../components/payment/ProviderDownList';
import { usePaymentFlow } from '../../components/payment/usePaymentFlow';

export default function PayOrderScreen() {
  const router = useRouter();
  const { orderId, method, phone } = useLocalSearchParams<{ orderId: string; method?: string; phone?: string }>();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const { clearCart } = useCart();
  const styles = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    if (authLoading || !orderId || user) return;
    router.replace(`/auth/phone?returnTo=${encodeURIComponent(`/pay/${String(orderId)}`)}` as any);
  }, [authLoading, orderId, user, router]);

  const [order, setOrder] = useState<Order | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(true);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    setLoadingOrder(true);
    OrderRepository.getOrderById(String(orderId))
      .then((res) => { if (active) setOrder(res); })
      .catch(() => { if (active) setOrder(null); })
      .finally(() => { if (active) setLoadingOrder(false); });
    return () => { active = false; };
  }, [orderId]);

  const initialMethod = (method as PaymentMethodCode) || 'MPESA';
  const initialPhone = phone ? String(phone) : undefined;

  const flow = usePaymentFlow({
    visible: Boolean(order),
    orderId: order?.id || String(orderId || ''),
    paymentType: 'ORDER_FULL',
    initialMethodCode: initialMethod,
    initialPhone,
    initialStep: initialPhone ? 'REQUESTING' : 'METHOD',
    onPaymentVerified: () => {
      clearCart();
      setTimeout(() => {
        router.replace(`/(tabs)/orders?highlight=${encodeURIComponent(String(orderId))}` as any);
      }, 320);
    },
  });

  if (loadingOrder) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ConnectionNotice scope="orders" />
        <PaymentScreenSkeleton />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('commonBack')}
        >
          <Icon name="back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>{t('paymentTitleMeal')}</Text>
        <View style={styles.topSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <OfflinePayCard
            isOffline={flow.isOffline}
            needsBackOnlineConfirm={flow.needsBackOnlineConfirm}
            amountTzs={order?.totalTzs || 0}
            onConfirmAfterReconnect={() => void flow.handleTriggerPaymentRequest()}
          />

          {flow.step === 'METHOD' ? (
            <MethodPicker
              colors={colors}
              selectedMethod={flow.selectedMethod}
              onSelectMethod={flow.setSelectedMethod}
              onContinue={() => flow.setStep('PHONE')}
              enabledMethods={flow.enabledMethods}
            />
          ) : null}

          {flow.step === 'PHONE' ? (
            <PhoneField
              colors={colors}
              selectedMethod={flow.selectedMethod}
              payerPhone={flow.payerPhone}
              onChangePhone={flow.setPayerPhone}
              onSelectMethod={flow.setSelectedMethod}
              onChangeMethodClick={() => flow.setStep('METHOD')}
              onSubmit={() => void flow.handleTriggerPaymentRequest()}
              onBack={() => flow.setStep('METHOD')}
              phoneError={flow.phoneError}
              totalBill={order?.totalTzs || 0}
            />
          ) : null}

          {(flow.step === 'REQUESTING' || flow.step === 'AWAITING_APPROVAL' || flow.step === 'VERIFYING') ? (
            <PayWaitScreen
              amountTzs={order?.totalTzs || 0}
              restaurantName={order?.restaurantName || ''}
              method={flow.selectedMethod}
              payerPhone={flow.payerPhone}
              remainingSeconds={flow.countdownSeconds}
              promptActiveMessage={flow.promptActiveMessage}
              onResendPrompt={() => void flow.handleResendAction()}
              onPayAnotherWay={() => void flow.handleChangeMethodAction()}
            />
          ) : null}

          {flow.step === 'SUCCESS' ? (
            <PayWaitScreen
              amountTzs={order?.totalTzs || 0}
              restaurantName={order?.restaurantName || ''}
              method={flow.selectedMethod}
              payerPhone={flow.payerPhone}
              remainingSeconds={0}
              isPaidSuccess
              onResendPrompt={() => {}}
              onPayAnotherWay={() => {}}
            />
          ) : null}

          {(flow.step === 'FAILED' || flow.step === 'EXPIRED') && flow.providerDownCode ? (
            <ProviderDownList
              downMethodCode={flow.providerDownCode}
              downMethodName={flow.selectedMethod.displayName}
              selectedMethod={flow.selectedMethod.id}
              onSelectMethod={(code) => {
                const cfg = getMobileMoneyMethodConfig(code) || MOBILE_MONEY_METHODS[0];
                flow.setSelectedMethod(cfg);
              }}
              restaurantName={order?.restaurantName || ''}
              onConfirmMethod={() => {
                flow.setProviderDownCode(null);
                void flow.handleRetrySameAction();
              }}
            />
          ) : null}

          {(flow.step === 'FAILED' || flow.step === 'EXPIRED') && !flow.providerDownCode ? (
            <PayFailView
              method={flow.selectedMethod}
              classifiedFailure={flow.classifiedFailure}
              serverStatus={flow.lastServerStatus}
              stillPendingAfterCountdown={flow.stillPendingNotice || (flow.countdownSeconds <= 0 && flow.lastServerStatus === 'PENDING')}
              isCheckingStatus={flow.isCheckingStatus}
              onCheckAgain={() => void flow.handleImmediateStatusCheck()}
              onTryAgain={() => void flow.handleRetrySameAction()}
              onPayAnotherWay={() => void flow.handleChangeMethodAction()}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
    },
    backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Typography.heading3, fontWeight: '800', color: colors.textPrimary },
    topSpacer: { width: 40 },
    scrollContent: { padding: Spacing.md, paddingBottom: Spacing.xl },
    inner: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  });
