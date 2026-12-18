import { log } from '../../lib/log';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { pickLocalized } from '../../i18n/translate';
import { Typography } from '../../theme/typography';
import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PaymentRepository } from '../../repositories/payments.repository';
import { Order, Payment } from '../../types/domain';
import { formatTzs } from '../../utils/formatters';
import { normalizeTanzaniaPhone, isValidTanzaniaPhone, formatTanzaniaPhoneDisplay } from '../../utils/phone';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import {
  MOBILE_MONEY_METHODS,
  MobileMoneyMethodConfig,
  getMobileMoneyMethodConfig,
  detectCarrierFromPhone,
  PAYMENT_SECURITY_PIN_NOTICE_EN,
  PAYMENT_SECURITY_PIN_NOTICE_SW,
} from '../../constants/paymentMethods';
import { PaymentMethodCard } from '../payments/PaymentMethodCard';
import { generatePaymentAttemptId } from '../payments/paymentFlow';
import { translate } from '../../i18n/translate';

interface PaymentRetryModalProps {
  visible: boolean;
  order: Order | null;
  onClose: () => void;
  onPaymentSuccess?: () => void;
}

export const PaymentRetryModal: React.FC<PaymentRetryModalProps> = ({
  visible,
  order,
  onClose,
  onPaymentSuccess,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { language } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [selectedMethod, setSelectedMethod] = useState<MobileMoneyMethodConfig>(
    MOBILE_MONEY_METHODS[0]
  );
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible && order) {
      setErrorMessage(null);
      const initialPhone = order.customerPhone || user?.phone || '';
      setPhoneNumber(initialPhone);
      setSelectedMethod(MOBILE_MONEY_METHODS[0]);
    }
  }, [visible, order, user?.phone]);

  if (!visible || !order) return null;

  const handlePay = async () => {
    setErrorMessage(null);

    const trimmedPhone = phoneNumber.trim();
    if (!trimmedPhone) {
      setErrorMessage(
        translate("customer.paymentRetry.pleaseEnterAMobile", language)
      );
      return;
    }

    const normalizedPhone = normalizeTanzaniaPhone(trimmedPhone);
    if (!normalizedPhone || !isValidTanzaniaPhone(trimmedPhone)) {
      setErrorMessage(
        translate("customer.paymentRetry.invalidPhoneNumberPlease", language)
      );
      return;
    }

    try {
      setIsSubmitting(true);
      const existingPayments = await PaymentRepository.getByOrderId(order.id).catch(() => []);
      const isAlreadyPaid =
        existingPayments.some(
          (p: Payment) => p.status === 'SUCCESS' || (p.status as any) === 'PAID' || (p.status as any) === 'COMPLETED'
        ) || order.paymentStatus === 'SUCCESS' || (order.paymentStatus as any) === 'PAID';

      if (isAlreadyPaid) {
        showToast(
          translate("customer.paymentRetry.thisOrderHasAlready", language),
          'info'
        );
        onClose();
        if (onPaymentSuccess) onPaymentSuccess();
        return;
      }

      const attemptId = generatePaymentAttemptId();
      const idempotencyKey = `order_retry_${order.id}_${attemptId}`;

      const result = await PaymentRepository.createForOrder({
        orderId: order.id,
        methodCode: selectedMethod.id,
        payerPhone: normalizedPhone,
        idempotencyKey,
      });

      if (!result.success) {
        throw new Error(result.error || 'Payment request was not accepted by payment gateway.');
      }

      showToast({
        type: 'success',
        duration: 6000,
        message:
          translate("customer.paymentRetry.paymentPromptOfSent", language, { v0: formatTzs(order.totalTzs), v1: formatTanzaniaPhoneDisplay(normalizedPhone), v2: selectedMethod.displayName }),
      });
      onClose();
      if (onPaymentSuccess) onPaymentSuccess();
    } catch (err: any) {
      log.error('Payment retry error:', err);
      setErrorMessage(err.message || 'Payment initiation failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, isLargeScreen && styles.largeSheet]}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>
                {translate("customer.paymentRetry.completeOrderPayment", language)}
              </Text>
              <Text style={styles.subtitle}>
                #{order.orderNumber || order.id} • {order.restaurantName || 'Restaurant'}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn} disabled={isSubmitting}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            {/* Amount Due Card */}
            <View style={styles.amountCard}>
              <Text style={styles.amountLabel}>
                {translate("customer.paymentRetry.totalAmountDue", language)}
              </Text>
              <Text style={styles.amountValue}>{formatTzs(order.totalTzs)}</Text>
            </View>

            {/* Provider Selection */}
            <Text style={styles.sectionLabel}>
              {translate("customer.paymentRetry.selectMobileMoneyProvider", language)}
            </Text>
            <View style={styles.providersList} accessibilityRole="radiogroup">
              {MOBILE_MONEY_METHODS.map((provider) => (
                <PaymentMethodCard
                  key={provider.id}
                  method={provider}
                  selected={selectedMethod.id === provider.id}
                  onSelect={(p) => setSelectedMethod(p)}
                  disabled={isSubmitting}
                />
              ))}
            </View>

            {/* Phone Number Input */}
            <Text style={styles.sectionLabel}>
              {translate("customer.paymentRetry.paymentPhoneNumber", language)}
            </Text>
            <View
              style={[
                styles.phoneInputContainer,
                {
                  backgroundColor: colors.surfaceInteractive,
                  borderColor: errorMessage ? colors.danger : colors.border,
                },
              ]}
            >
              <Ionicons name="call-outline" size={20} color={colors.textSecondary} style={styles.phoneIcon} />
              <TextInput
                style={[styles.phoneInput, { color: colors.text }]}
                value={phoneNumber}
                onChangeText={(val) => {
                  setPhoneNumber(val);
                  setErrorMessage(null);
                }}
                placeholder="0754 000 000 au +255..."
                placeholderTextColor={colors.textMuted}
                keyboardType="phone-pad"
                editable={!isSubmitting}
                maxLength={16}
              />
            </View>

            {/* PIN Security Notice */}
            <View style={styles.securityBox}>
              <Ionicons name="shield-checkmark" size={16} color={colors.success} />
              <Text style={styles.securityText}>
                {pickLocalized(language, PAYMENT_SECURITY_PIN_NOTICE_EN, PAYMENT_SECURITY_PIN_NOTICE_SW)}
              </Text>
            </View>

            {/* Error Message */}
            {errorMessage && (
              <View style={styles.errorContainer}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            {/* Submit Button */}
            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary, opacity: isSubmitting ? 0.6 : 1 },
              ]}
              onPress={handlePay}
              disabled={isSubmitting}
              activeOpacity={0.8}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <>
                  <Ionicons name="phone-portrait-outline" size={20} color={colors.white} />
                  <Text style={styles.submitBtnText}>
                    {translate("customer.paymentRetry.requestPaymentPrompt", language)}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
                {translate("customer.paymentRetry.payLater", language)}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: Radii.xxl,
      borderTopRightRadius: Radii.xxl,
      maxHeight: '90%',
      paddingBottom: 24,
      ...Shadows.lg,
    },
    largeSheet: {
      maxWidth: 520,
      alignSelf: 'center',
      borderRadius: Radii.xxl,
      marginBottom: 'auto',
      marginTop: 'auto',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.xl,
      paddingBottom: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    title: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '800',
      color: colors.text,
    },
    subtitle: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
    },
    closeBtn: {
      padding: 6,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceHover,
    },
    scroll: {
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.lg,
    },
    amountCard: {
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
      alignItems: 'center',
      marginBottom: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    amountLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    amountValue: {
      fontSize: Typography.title.fontSize,
      fontWeight: '900',
      color: colors.primary,
      marginTop: 4,
    },
    sectionLabel: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.text,
      marginBottom: Spacing.sm,
    },
    providersList: {
      marginBottom: Spacing.md,
    },
    phoneInputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      marginBottom: Spacing.md,
    },
    phoneIcon: {
      marginRight: Spacing.sm,
    },
    phoneInput: {
      flex: 1,
      height: 48,
      fontSize: Typography.body.fontSize,
      fontWeight: '600',
    },
    securityBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 10,
      borderRadius: 10,
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: Spacing.md,
    },
    securityText: {
      fontSize: Typography.caption.fontSize,
      lineHeight: 16,
      color: colors.text,
      flex: 1,
    },
    errorContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.dangerSoft || colors.dangerSoft,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      marginBottom: Spacing.md,
    },
    errorText: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.danger,
      flex: 1,
    },
    submitBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      height: 50,
      borderRadius: Radii.lg,
      marginBottom: Spacing.sm,
    },
    submitBtnText: {
      color: colors.white,
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
    },
    cancelBtn: {
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelBtnText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
    },
  });
