import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { LegalConsentRepository } from '../../repositories/legalConsent.repository';
import {
  completeCustomerPhoneProfile,
  formatTanzaniaLocalPhoneInput,
  normalizeCustomerPhoneInput,
  sendPhoneLoginOtp,
  verifyPhoneLoginOtp,
} from '../../services/phoneAuth.service';
import { supabase } from '../../lib/supabase';

export type PhoneSignInStep = 1 | 2 | 3 | 'WELCOME_BACK';
export type PhoneSignInErrorCode =
  | 'INVALID_PHONE'
  | 'CODE_MISMATCH'
  | 'CODE_EXPIRED'
  | 'RATE_LIMITED'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONFLICT_EMAIL'
  | 'UNKNOWN'
  | null;

export interface UsePhoneSignInProps {
  onComplete: () => void;
  initialStep?: 1 | 2 | 3;
  initialPhone?: string;
}

export function usePhoneSignIn({
  onComplete,
  initialStep = 1,
  initialPhone = '',
}: UsePhoneSignInProps) {
  const { language, t } = useLanguage();
  const { refreshProfile } = useAuth();
  const lang = language === 'sw' ? 'sw' : 'en';

  const [step, setStep] = useState<PhoneSignInStep>(initialStep);
  const [phoneInput, setPhoneInputState] = useState(() => formatTanzaniaLocalPhoneInput(initialPhone));
  const setPhoneInput = useCallback((raw: string) => {
    setPhoneInputState(formatTanzaniaLocalPhoneInput(raw));
  }, []);
  const [e164Phone, setE164Phone] = useState(() => normalizeCustomerPhoneInput(initialPhone) || '');
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSavingName, setIsSavingName] = useState(false);
  const [errorCode, setErrorCode] = useState<PhoneSignInErrorCode>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [welcomeBackName, setWelcomeBackName] = useState('');

  const verifyingLockRef = useRef(false);
  const lastSubmittedCodeRef = useRef('');

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const sendOtp = useCallback(async (overridePhone?: string) => {
    const raw = overridePhone ?? phoneInput;
    const normalized = normalizeCustomerPhoneInput(raw);
    if (!normalized) {
      setErrorCode('INVALID_PHONE');
      setErrorMessage(t('paymentPhoneInvalid'));
      return false;
    }

    setIsSending(true);
    setErrorCode(null);
    setErrorMessage(null);
    try {
      const res = await sendPhoneLoginOtp(raw, lang, Platform.OS === 'web' ? captchaToken : undefined);
      setCaptchaToken('');
      setTurnstileResetKey((k) => k + 1);

      if (res.conflictWithEmailAccount) {
        setErrorCode('CONFLICT_EMAIL');
        setErrorMessage(t('authPhoneConflictEmail') || 'This phone belongs to an email account.');
        return false;
      }
      if (res.rateLimited) {
        setErrorCode('RATE_LIMITED');
        setErrorMessage(t('authRateLimitedMsg'));
        return false;
      }
      if (res.providerUnavailable) {
        setErrorCode('PROVIDER_UNAVAILABLE');
        setErrorMessage(t('authSmsProviderUnavailable'));
        return false;
      }
      if (!res.ok) {
        setErrorCode('UNKNOWN');
        setErrorMessage(t('authSmsProviderUnavailable'));
        return false;
      }

      setE164Phone(res.e164Phone || normalized);
      setCode('');
      lastSubmittedCodeRef.current = '';
      setCooldownSeconds(Number((res as any).cooldownRemainingSeconds) || 60);
      setStep(2);
      return true;
    } finally {
      setIsSending(false);
    }
  }, [phoneInput, lang, captchaToken, t]);

  const resendOtp = useCallback(async () => {
    if (cooldownSeconds > 0 || isSending) return false;
    return sendOtp(e164Phone || phoneInput);
  }, [cooldownSeconds, isSending, sendOtp, e164Phone, phoneInput]);

  const verifyCode = useCallback(async (digits: string) => {
    const clean = digits.replace(/\D/g, '');
    if (clean.length !== 6) return;
    if (verifyingLockRef.current || lastSubmittedCodeRef.current === clean) return;

    verifyingLockRef.current = true;
    lastSubmittedCodeRef.current = clean;
    setIsVerifying(true);
    setErrorCode(null);
    setErrorMessage(null);

    try {
      const targetPhone = e164Phone || normalizeCustomerPhoneInput(phoneInput) || '';
      const res = await verifyPhoneLoginOtp(targetPhone, clean);
      if (!res.ok) {
        const mapped = res.errorCode === 'CODE_EXPIRED'
          ? 'CODE_EXPIRED'
          : res.errorCode === 'RATE_LIMITED'
            ? 'RATE_LIMITED'
            : 'CODE_MISMATCH';
        setErrorCode(mapped);
        setErrorMessage(
          mapped === 'CODE_EXPIRED'
            ? t('authCodeExpired')
            : mapped === 'RATE_LIMITED'
              ? t('authRateLimitedMsg')
              : t('authCodeWrong')
        );
        setCode('');
        return;
      }

      await refreshProfile();
      if (res.needsProfileSetup) {
        setStep(3);
        return;
      }

      let displayName = '';
      if (res.userId) {
        try {
          const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', res.userId).maybeSingle();
          displayName = String((prof as any)?.full_name || '').trim();
        } catch {}
      }
      setWelcomeBackName(displayName);
      setStep('WELCOME_BACK');
    } finally {
      verifyingLockRef.current = false;
      setIsVerifying(false);
    }
  }, [e164Phone, phoneInput, t, refreshProfile]);

  // WebOTP SMS autofill on web step 2
  useEffect(() => {
    if (Platform.OS !== 'web' || step !== 2) return;
    if (typeof navigator === 'undefined' || !('OTPCredential' in (globalThis as any)) || !(navigator as any).credentials?.get) {
      return;
    }
    const ac = new AbortController();
    (navigator as any).credentials
      .get({ otp: { transport: ['sms'] }, signal: ac.signal })
      .then((otp: any) => {
        const received = String(otp?.code || '').replace(/\D/g, '').slice(0, 6);
        if (received.length === 6) {
          setCode(received);
          void verifyCode(received);
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [step, verifyCode]);

  const handleCodeChange = useCallback((raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setCode(clean);
    if (clean.length < 6) {
      lastSubmittedCodeRef.current = '';
    }
    if (errorCode) {
      setErrorCode(null);
      setErrorMessage(null);
    }
    if (clean.length === 6) {
      void verifyCode(clean);
    }
  }, [errorCode, verifyCode]);

  const saveName = useCallback(async () => {
    const trimmed = fullName.trim();
    if (trimmed.length < 2) return;
    setIsSavingName(true);
    try {
      const res = await completeCustomerPhoneProfile(trimmed);
      if (!res.ok) {
        setErrorCode('UNKNOWN');
        setErrorMessage(res.error || t('orderFailed'));
        return;
      }
      await LegalConsentRepository.acceptCustomerSignupTerms(lang).catch(() => {});
      await refreshProfile();
      onComplete();
    } finally {
      setIsSavingName(false);
    }
  }, [fullName, lang, t, refreshProfile, onComplete]);

  return {
    step, setStep, phoneInput, setPhoneInput, e164Phone, code, handleCodeChange,
    fullName, setFullName, captchaToken, setCaptchaToken, turnstileResetKey,
    cooldownSeconds, isSending, isVerifying, isSavingName, errorCode, errorMessage,
    welcomeBackName, sendOtp, resendOtp, saveName, onComplete,
  };
}
