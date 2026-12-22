import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { DESKTOP_MIN_WIDTH } from '../constants/layout';
import { MOBILE_MONEY_METHODS } from '../constants/paymentMethods';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { ThemeColors } from '../theme/palettes';
import { Spacing } from '../theme/spacing';
import { Typography } from '../theme/typography';
import { Icon } from '../components/ui';
import { LinkPhoneModal } from '../components/auth/LinkPhoneModal';
import { PaymentCheckoutModal } from '../components/PaymentCheckoutModal';
import { ArrivalCard } from '../components/checkout/ArrivalCard';
import { CheckoutErrorBanner } from '../components/checkout/CheckoutErrorBanner';
import { CheckoutFooter } from '../components/checkout/CheckoutFooter';
import { CheckoutSignInPanel } from '../components/checkout/CheckoutSignInPanel';
import { OrderSummarySection } from '../components/checkout/OrderSummarySection';
import { PayMethodSection } from '../components/checkout/PayMethodSection';
import { WhereSection } from '../components/checkout/WhereSection';
import { useCheckoutState } from '../components/checkout/useCheckoutState';

export default function CheckoutScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const s = useCheckoutState();
  const [openStepA, setOpenStepA] = useState<'where' | 'pay' | 'order'>('where');
  const [whereOpenB, setWhereOpenB] = useState(false);
  const [payOpenB, setPayOpenB] = useState(false);

  useEffect(() => {
    if (s.items.length === 0 && !s.createdOrder) {
      router.replace('/cart' as any);
    }
  }, [s.items.length, s.createdOrder, router]);

  if (s.items.length === 0 && !s.createdOrder) {
    return null;
  }

  const totalTzs = s.serverPreview?.totalTzs ?? s.items.reduce((acc, i) => acc + i.priceTzs * i.quantity, 0);
  const methodMeta = MOBILE_MONEY_METHODS.find((m) => m.id === s.selectedMethod);
  const methodLabel = s.selectedMethod === 'CASH_ON_DELIVERY' ? (t('paymentMethodCash') || 'Cash') : (methodMeta?.displayName || s.selectedMethod);

  const onCashSuccess = (orderId: string) => {
    router.replace(`/(tabs)/orders?highlight=${encodeURIComponent(orderId)}` as any);
  };

  const whereNode = (
    <WhereSection
      layoutMode={isDesktop ? 'B' : s.layoutMode}
      expanded={isDesktop ? true : s.layoutMode === 'A' ? openStepA === 'where' : whereOpenB}
      onToggleExpand={() => (s.layoutMode === 'A' ? setOpenStepA('where') : setWhereOpenB((v) => !v))}
      onDone={s.layoutMode === 'A' ? () => setOpenStepA('pay') : undefined}
      isPickup={s.isPickup}
      restaurantName={s.restaurantName || ''}
      branchAddress={s.branchName}
      savedAddresses={s.savedAddresses}
      selectedAddressId={s.selectedAddressId}
      onSelectSavedAddress={(addr) => {
        s.setSelectedAddressId(addr.id);
        s.setDeliveryAddress(addr.streetAddress);
        if (addr.latitude != null && addr.longitude != null) {
          s.setDestinationCoords({ latitude: addr.latitude, longitude: addr.longitude });
        }
      }}
      deliveryAddress={s.deliveryAddress}
      onChangeDeliveryAddress={s.setDeliveryAddress}
      landmark={s.landmark}
      onChangeLandmark={s.setLandmark}
      dropoffPreference={s.dropoffPreference}
      onChangeDropoffPreference={s.setDropoffPreference}
      destinationCoords={s.destinationCoords}
      onPinSave={(coords) => {
        s.setDestinationCoords(coords);
        if (coords.landmark) s.setLandmark(coords.landmark);
      }}
      deliveryPricingMode={s.deliveryPricingMode}
      deliveryZones={s.deliveryZones}
      selectedDeliveryZone={s.selectedDeliveryZone}
      onSelectDeliveryZone={s.setSelectedDeliveryZone}
      quoteError={s.quoteError}
      isOutsideDeliveryRange={s.isOutsideDeliveryRange}
      stepNumber={isDesktop || s.layoutMode === 'A' ? 1 : undefined}
    />
  );

  const payNode = (
    <PayMethodSection
      layoutMode={isDesktop ? 'B' : s.layoutMode}
      expanded={isDesktop ? true : s.layoutMode === 'A' ? openStepA === 'pay' : payOpenB}
      onToggleExpand={() => (s.layoutMode === 'A' ? setOpenStepA('pay') : setPayOpenB((v) => !v))}
      onDone={s.layoutMode === 'A' ? () => setOpenStepA('order') : undefined}
      selectedMethod={s.selectedMethod}
      onSelectMethod={s.setSelectedMethod}
      payerPhone={s.payerPhone}
      onChangePayerPhone={s.setPayerPhone}
      branchId={s.effectiveBranchId || undefined}
      totalTzs={totalTzs}
      usedLastTime={s.usedLastTime}
      stepNumber={isDesktop ? 3 : s.layoutMode === 'A' ? 2 : undefined}
    />
  );

  const orderNode = (
    <OrderSummarySection
      items={s.items}
      preview={s.serverPreview}
      areaLabel={s.customerLocation.serviceAreaName}
      isPickup={s.isPickup}
      expanded={isDesktop || s.layoutMode === 'B' || openStepA === 'order'}
      onToggleExpand={() => setOpenStepA((cur) => (cur === 'order' ? 'where' : 'order'))}
      onEditInCart={() => router.push('/cart' as any)}
      stepNumber={!isDesktop && s.layoutMode === 'A' ? 3 : undefined}
      restaurantName={s.restaurantName}
    />
  );

  const footerProps = {
    totalTzs,
    selectedMethod: s.selectedMethod,
    methodLabel,
    payerPhone: s.payerPhone,
    disabledReason: s.disabledReason,
    isSubmitting: s.isSubmitting,
    onPressPay: () => void s.handlePayPress(onCashSuccess),
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('commonBack') || 'Back'}>
          <Icon name="back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>{t('checkoutTitle')}</Text>
        <View style={styles.topSpacer} />
      </View>

      {!s.user?.id ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.guestWrap}>
            <Text style={styles.guestTitle}>{t('checkoutSignInTitle')}</Text>
            <CheckoutSignInPanel colors={colors} onSuccess={() => {}} />
          </View>
        </ScrollView>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {s.checkoutError ? (
              <View style={styles.errWrap}>
                <CheckoutErrorBanner message={s.checkoutError} colors={colors} />
              </View>
            ) : null}

            {isDesktop ? (
              <View style={styles.desktopRow}>
                <View style={styles.desktopLeft}>
                  {whereNode}
                  <ArrivalCard preview={s.serverPreview} isLoading={s.isPreviewLoading} isPickup={s.isPickup} restaurantName={s.restaurantName || ''} branchAddress={s.branchName} isDesktop />
                  {payNode}
                </View>
                <View style={styles.desktopRight}>
                  {orderNode}
                  <CheckoutFooter {...footerProps} inlineCard />
                </View>
              </View>
            ) : (
              <View style={styles.mobileCol}>
                <ArrivalCard preview={s.serverPreview} isLoading={s.isPreviewLoading} isPickup={s.isPickup} restaurantName={s.restaurantName || ''} branchAddress={s.branchName} />
                {whereNode}
                {payNode}
                {orderNode}
              </View>
            )}
          </ScrollView>

          {!isDesktop ? <CheckoutFooter {...footerProps} bottomInset={insets.bottom} /> : null}
        </>
      )}

      {s.showPaymentModal && s.createdOrder ? (
        <PaymentCheckoutModal
          visible={s.showPaymentModal}
          onClose={() => s.setShowPaymentModal(false)}
          restaurantName={s.restaurantName || ''}
          restaurantId={s.restaurantId || ''}
          orderId={s.createdOrder.id}
          amountTzs={s.createdOrder.totalTzs || totalTzs}
          initialMethodCode={s.selectedMethod}
          initialPhone={s.payerPhone}
          onPaymentSuccess={() => {
            s.clearCart();
            s.setShowPaymentModal(false);
            router.replace(`/(tabs)/orders?highlight=${encodeURIComponent(s.createdOrder!.id)}` as any);
          }}
        />
      ) : null}

      <LinkPhoneModal visible={s.showLinkPhoneModal} onSuccess={() => s.setShowLinkPhoneModal(false)} onDismiss={() => s.setShowLinkPhoneModal(false)} />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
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
    guestWrap: { width: '100%', maxWidth: 480, alignSelf: 'center' },
    guestTitle: { ...Typography.heading2, color: colors.textPrimary, marginBottom: Spacing.md },
    errWrap: { maxWidth: 1060, width: '100%', alignSelf: 'center', marginBottom: Spacing.sm },
    mobileCol: { width: '100%', maxWidth: 640, alignSelf: 'center' },
    desktopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.lg, maxWidth: 1060, width: '100%', alignSelf: 'center' },
    desktopLeft: { flex: 1, maxWidth: 640 },
    desktopRight: { width: 380 },
  });
