import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { BottomSheet } from '../ui';
import { CodeStep } from './CodeStep';
import { NameStep } from './NameStep';
import { PhoneNumberStep } from './PhoneNumberStep';
import { usePhoneSignIn } from './usePhoneSignIn';
import { WelcomeBack } from './WelcomeBack';

export interface SignInSheetProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const SignInSheet: React.FC<SignInSheetProps> = ({
  visible,
  onClose,
  onSuccess,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { restaurantName, totalItems, estimatedTotalBillTzs, subtotalTzs } = useCart();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const flow = usePhoneSignIn({ onComplete: onSuccess });
  const snapRatio = flow.step === 1 ? 0.72 : 0.92;
  const displayTotal = estimatedTotalBillTzs || subtotalTzs;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      maxHeightRatio={snapRatio}
    >
      {totalItems > 0 && restaurantName ? (
        <View style={styles.cartCard}>
          <Text style={styles.cartCardText}>
            {t('authSheetCartSaved')
              .replace('{restaurant}', restaurantName)
              .replace('{count}', formatItemCount(totalItems, language))
              .replace('{total}', formatMoney(displayTotal))}
          </Text>
        </View>
      ) : null}

      {flow.step === 1 ? (
        <>
          <Text style={styles.sheetTitle}>{t('authSheetTitle')}</Text>
          <Text style={styles.sheetBody}>{t('authSheetBody')}</Text>
          <PhoneNumberStep
            phoneInput={flow.phoneInput}
            onChangePhone={flow.setPhoneInput}
            onSubmit={() => void flow.sendOtp()}
            isSending={flow.isSending}
            errorMessage={flow.errorMessage}
            onCaptchaToken={flow.setCaptchaToken}
            turnstileResetKey={flow.turnstileResetKey}
            showStaffEmailLink={false}
          />
        </>
      ) : null}

      {flow.step === 2 ? (
        <CodeStep
          e164Phone={flow.e164Phone}
          code={flow.code}
          onChangeCode={flow.handleCodeChange}
          onChangeNumber={() => flow.setStep(1)}
          isVerifying={flow.isVerifying}
          cooldownSeconds={flow.cooldownSeconds}
          errorCode={flow.errorCode}
          errorMessage={flow.errorMessage}
          onResendSms={() => void flow.resendOtp()}
        />
      ) : null}

      {flow.step === 3 ? (
        <NameStep
          fullName={flow.fullName}
          onChangeName={flow.setFullName}
          onContinue={() => void flow.saveName()}
          isSaving={flow.isSavingName}
        />
      ) : null}

      {flow.step === 'WELCOME_BACK' ? (
        <WelcomeBack
          name={flow.welcomeBackName}
          cartRestaurantName={restaurantName}
          cartItemCount={totalItems}
          cartTotalTzs={displayTotal}
          onContinue={onSuccess}
        />
      ) : null}
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    cartCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      marginBottom: Spacing.md,
    },
    cartCardText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    sheetTitle: { ...Typography.heading2, color: colors.textPrimary },
    sheetBody: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 4, marginBottom: Spacing.lg },
  });
