import React from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { SignupStyles } from './signupStyles';

interface Props {
  isPhoneVerified: boolean;
  otpSent: boolean;
  otpCode: string;
  cooldown: number;
  isSending: boolean;
  isVerifying: boolean;
  otpError?: string;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onChangeOtpCode: (val: string) => void;
  onSendOtp: () => void;
  onVerifyOtp: () => void;
}

export const Step1OtpBox: React.FC<Props> = ({
  isPhoneVerified,
  otpSent,
  otpCode,
  cooldown,
  isSending,
  isVerifying,
  otpError,
  t,
  colors,
  styles,
  onChangeOtpCode,
  onSendOtp,
  onVerifyOtp,
}) => {
  if (isPhoneVerified) {
    return (
      <View style={styles.verifiedPill}>
        <Ionicons name="checkmark-circle" size={16} color={colors.success} />
        <Text style={styles.verifiedPillText}>{t('signupPhoneVerifiedBadge')}</Text>
      </View>
    );
  }

  const otpBtnLabel =
    cooldown > 0
      ? `${t('signupResendIn')} ${cooldown}s`
      : otpSent
      ? t('signupResendCode')
      : t('signupSendCodeBtn');

  return (
    <>
      <TouchableOpacity
        style={[styles.primaryBtn, (isSending || cooldown > 0) && { opacity: 0.7 }]}
        onPress={onSendOtp}
        disabled={isSending || cooldown > 0}
      >
        {isSending ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.primaryBtnText}>{otpBtnLabel}</Text>
        )}
      </TouchableOpacity>

      {otpSent && (
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>{t('signupOtpLabel')}</Text>
          <TextInput
            style={[styles.input, otpError && styles.inputError]}
            value={otpCode}
            onChangeText={(v) => onChangeOtpCode(v.replace(/[^0-9]/g, '').slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            placeholder={t('signupOtpPlaceholder')}
            placeholderTextColor={colors.textMuted}
          />
          {!!otpError && <Text style={styles.errorText}>{otpError}</Text>}
          <TouchableOpacity
            style={[styles.primaryBtn, isVerifying && { opacity: 0.7 }]}
            onPress={onVerifyOtp}
            disabled={isVerifying}
          >
            {isVerifying ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryBtnText}>{t('signupVerifyCodeBtn')}</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </>
  );
};
