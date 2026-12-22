import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import {
  sendPhoneLoginOtp,
  verifyPhoneLoginOtp,
  completeCustomerPhoneProfile,
  requestPhoneLinkOtp,
  verifyPhoneLinkOtp,
} from '../../services/phoneAuth.service';
import { PhoneStepInput } from './PhoneStepInput';
import { PhoneStepCode } from './PhoneStepCode';
import { PhoneStepProfile } from './PhoneStepProfile';
import { translate } from '../../i18n/translate';
import { LegalConsentRepository } from '../../repositories/legalConsent.repository';

export type PhoneAuthStep = 1 | 2 | 3;

export interface PhoneAuthFlowProps {
  mode?: 'signin' | 'link';
  initialStep?: PhoneAuthStep;
  initialPhone?: string;
  onSuccess: () => void;
  onUseEmail?: () => void;
  showEmailFallback?: boolean;
  step1Title?: string;
  step1Subtitle?: string;
}

export const PhoneAuthFlow: React.FC<PhoneAuthFlowProps> = ({
  mode = 'signin',
  initialStep = 1,
  initialPhone = '',
  onSuccess,
  onUseEmail,
  showEmailFallback = true,
  step1Title,
  step1Subtitle,
}) => {
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const { hydrateAuthenticatedSession, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [step, setStep] = useState<PhoneAuthStep>(initialStep);
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [e164Phone, setE164Phone] = useState(initialPhone || '+255754000101');
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailConflict, setEmailConflict] = useState(false);
  const [_turnstileToken, setTurnstileToken] = useState<string>('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const handleSendCode = async () => {
    setError(null);
    setEmailConflict(false);
    setLoading(true);
    try {
      const res =
        mode === 'link'
          ? await requestPhoneLinkOtp(phoneInput)
          : await sendPhoneLoginOtp(phoneInput, lang, _turnstileToken);

      if (res.conflictWithEmailAccount) {
        setEmailConflict(true);
        return;
      }
      if (!res.ok) {
        if (res.error === 'INVALID_PHONE') {
          setError(t('phoneAuthPhoneInvalid'));
        } else if (res.rateLimited) {
          setError(t('phoneAuthRateLimited'));
        } else {
          setError(res.error || t('phoneAuthPhoneInvalid'));
        }
        return;
      }

      setE164Phone(res.e164Phone || phoneInput);
      setCode('');
      setCooldown(60);
      setStep(2);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setError(null);
    setResending(true);
    try {
      const res =
        mode === 'link'
          ? await requestPhoneLinkOtp(e164Phone)
          : await sendPhoneLoginOtp(e164Phone, lang);

      if (!res.ok) {
        setError(res.rateLimited ? t('phoneAuthRateLimited') : res.error || t('phoneAuthPhoneInvalid'));
        return;
      }
      setCooldown(60);
      showToast(t('phoneAuthCodeResent'), 'success');
    } finally {
      setResending(false);
    }
  };

  const handleVerify = async () => {
    setError(null);
    if (code.length !== 6) {
      setError(t('phoneAuthCodeInvalid'));
      return;
    }

    setLoading(true);
    try {
      if (mode === 'link') {
        const res = await verifyPhoneLinkOtp(e164Phone, code);
        if (!res.ok) {
          setError(t('phoneAuthInvalidCode'));
          return;
        }
        await refreshProfile();
        showToast(t('phoneLinkSuccess'), 'success');
        onSuccess();
        return;
      }

      const res = await verifyPhoneLoginOtp(e164Phone, code);
      if (!res.ok) {
        setError(t('phoneAuthInvalidCode'));
        return;
      }

      if (res.needsProfileSetup) {
        setStep(3);
        return;
      }

      await hydrateAuthenticatedSession();
      onSuccess();
    } finally {
      setLoading(false);
    }
  };

  const handleFinishProfile = async () => {
    setError(null);
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setError(t('phoneAuthNameRequired'));
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t('phoneAuthEmailInvalid'));
      return;
    }

    setLoading(true);
    try {
      const res = await completeCustomerPhoneProfile(trimmedName, trimmedEmail || undefined);
      if (!res.ok) {
        setError(res.error || t('phoneAuthNameRequired'));
        return;
      }
      await LegalConsentRepository.acceptCustomerSignupTerms(lang).catch(() => {});
      await hydrateAuthenticatedSession();
      onSuccess();
    } finally {
      setLoading(false);
    }
  };

  const totalSteps = mode === 'link' ? 2 : 3;

  return (
    <View style={styles.wrapper}>
      <View style={styles.stepPillRow}>
        <Text style={styles.stepPillText}>
          {t('phoneAuthStepIndicator')
            .replace('{step}', String(step))
            .replace('{total}', String(totalSteps))}
        </Text>
        <View style={styles.dotsRow}>
          {Array.from({ length: totalSteps }).map((_, idx) => {
            const active = idx + 1 <= step;
            return (
              <View
                key={idx}
                style={[styles.dot, active ? styles.dotActive : styles.dotInactive]}
              />
            );
          })}
        </View>
      </View>

      {step === 1 && (
        <PhoneStepInput
          phone={phoneInput}
          onChangePhone={(val) => {
            setPhoneInput(val);
            if (error) setError(null);
            if (emailConflict) setEmailConflict(false);
          }}
          onSubmit={handleSendCode}
          onUseEmail={onUseEmail}
          onEmailConflictSignIn={onUseEmail}
          loading={loading}
          error={error}
          emailConflict={emailConflict}
          title={step1Title}
          subtitle={step1Subtitle}
          showEmailFallback={mode === 'signin' && showEmailFallback}
          onTurnstileToken={setTurnstileToken}
        />
      )}

      {step === 2 && (
        <PhoneStepCode
          e164Phone={e164Phone}
          code={code}
          onChangeCode={(val) => {
            setCode(val);
            if (error) setError(null);
          }}
          onVerify={handleVerify}
          onResend={handleResend}
          onChangeNumber={() => {
            setStep(1);
            setCode('');
            setError(null);
          }}
          cooldownSeconds={cooldown}
          loading={loading}
          resending={resending}
          error={error}
        />
      )}

      {step === 3 && (
        <PhoneStepProfile
          fullName={fullName}
          email={email}
          onChangeFullName={(val) => {
            setFullName(val);
            if (error) setError(null);
          }}
          onChangeEmail={(val) => {
            setEmail(val);
            if (error) setError(null);
          }}
          onSubmit={handleFinishProfile}
          loading={loading}
          error={error}
        />
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: {
      width: '100%',
    },
    stepPillRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    stepPillText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    dotsRow: {
      flexDirection: 'row',
      gap: 6,
    },
    dot: {
      height: 6,
      borderRadius: Radii.full,
    },
    dotActive: {
      width: 20,
      backgroundColor: colors.primary,
    },
    dotInactive: {
      width: 6,
      backgroundColor: colors.border,
    },
  });
