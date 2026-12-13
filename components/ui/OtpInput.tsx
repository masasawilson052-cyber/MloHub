import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, Radii, Typography } from '../../constants/theme';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

interface OtpInputProps {
  phone: string;
  carrierName?: string;
  onComplete: (code: string) => void;
  onResend?: () => Promise<void>;
  isLoading?: boolean;
  error?: string | null;
  language?: 'en' | 'sw';
  cooldownSeconds?: number;
}

export const OtpInput: React.FC<OtpInputProps> = ({
  phone,
  carrierName,
  onComplete,
  onResend,
  isLoading = false,
  error = null,
  language = 'sw',
  cooldownSeconds = 60,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [secondsRemaining, setSecondsRemaining] = useState(cooldownSeconds);
  const [isResending, setIsResending] = useState(false);
  const inputRefs = useRef<Array<TextInput | null>>([]);

  // Countdown timer
  useEffect(() => {
    let timer: any;
    if (secondsRemaining > 0) {
      timer = setInterval(() => {
        setSecondsRemaining((prev) => Math.max(0, prev - 1));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [secondsRemaining]);

  const handleChangeText = (text: string, index: number) => {
    // Handle paste of multiple digits
    const cleaned = text.replace(/[^0-9]/g, '');
    if (cleaned.length > 1) {
      const newDigits = [...digits];
      for (let i = 0; i < 6; i++) {
        newDigits[i] = cleaned[i] || '';
      }
      setDigits(newDigits);
      const fullCode = newDigits.join('');
      if (fullCode.length === 6) {
        onComplete(fullCode);
      }
      inputRefs.current[Math.min(5, cleaned.length - 1)]?.focus();
      return;
    }

    const newDigits = [...digits];
    newDigits[index] = cleaned;
    setDigits(newDigits);

    // Auto-advance to next input
    if (cleaned && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    // Check if full code entered
    const fullCode = newDigits.join('');
    if (fullCode.length === 6) {
      onComplete(fullCode);
    }
  };

  const handleKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleResendPress = async () => {
    if (secondsRemaining > 0 || isResending || !onResend) return;
    setIsResending(true);
    try {
      await onResend();
      setSecondsRemaining(60);
      setDigits(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setIsResending(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Header Info */}
      <View style={styles.phoneBadge}>
        <Ionicons name="shield-checkmark" size={16} color={colors.primary} />
        <Text style={styles.phoneText}>
          {translate("common.otpInput.sentTo", language)}
          <Text style={styles.phoneHighlight}>{phone}</Text>
        </Text>
      </View>

      {carrierName ? (
        <Text style={styles.carrierText}>
          {translate("common.otpInput.carrier", language, { v0: carrierName })}
        </Text>
      ) : null}

      {/* 6 Digit Cells */}
      <View style={styles.cellsRow}>
        {digits.map((digit, index) => (
          <TextInput
            key={index}
            ref={(ref) => {
              inputRefs.current[index] = ref;
            }}
            style={[
              styles.cell,
              digit ? styles.cellFilled : null,
              error ? styles.cellError : null,
            ]}
            keyboardType="number-pad"
            maxLength={1}
            value={digit}
            onChangeText={(text) => handleChangeText(text, index)}
            onKeyPress={(e) => handleKeyPress(e, index)}
            editable={!isLoading}
            selectTextOnFocus
            accessibilityLabel={`Digit ${index + 1}`}
          />
        ))}
      </View>

      {/* Error Message */}
      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={16} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {/* Loading Indicator */}
      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loadingText}>
            {translate("common.otpInput.verifyingCode", language)}
          </Text>
        </View>
      ) : null}

      {/* Resend Action */}
      <View style={styles.resendContainer}>
        {secondsRemaining > 0 ? (
          <Text style={styles.cooldownText}>
            {translate("common.otpInput.didnTReceiveSms", language, { v0: secondsRemaining })}
          </Text>
        ) : (
          <TouchableOpacity
            style={styles.resendButton}
            onPress={handleResendPress}
            disabled={isResending}
          >
            {isResending ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <Ionicons name="refresh" size={16} color={colors.primary} />
                <Text style={styles.resendButtonText}>
                  {translate("common.otpInput.resendSmsCode", language)}
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
    width: '100%',
  },
  phoneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
  },
  phoneText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
  },
  phoneHighlight: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  carrierText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textMuted,
    marginBottom: Spacing.md,
  },
  cellsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 320,
    marginVertical: Spacing.md,
  },
  cell: {
    width: 44,
    height: 52,
    borderRadius: Radii.md,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.border,
    textAlign: 'center',
    fontSize: Typography.title.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    ...Platform.select({
      web: { outlineStyle: 'none' } as any,
    }),
  },
  cellFilled: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  cellError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radii.md,
    marginTop: Spacing.sm,
    maxWidth: '90%',
  },
  errorText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.danger,
    fontWeight: '500',
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.md,
  },
  loadingText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.primary,
    fontWeight: '600',
  },
  resendContainer: {
    marginTop: Spacing.lg,
    alignItems: 'center',
  },
  cooldownText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textMuted,
  },
  resendButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: Spacing.md,
  },
  resendButtonText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.primary,
    fontWeight: '600',
  },
});
