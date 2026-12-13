import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { ThemeColors } from '../../theme/palettes';
import {
  RestaurantSignupOtpService,
  normalizeTanzaniaPhone,
} from '../../services/RestaurantSignupOtpService';
import { SignupDraftState } from './signupTypes';
import { SignupStyles } from './signupStyles';
import { Step1AccountFields, getPasswordChecks } from './Step1AccountFields';
import { Step1OtpBox } from './Step1OtpBox';
import { translate } from '../../i18n/translate';

interface Props {
  draft: SignupDraftState;
  isAuthenticated: boolean;
  smsVerificationAvailable?: boolean;
  language: 'en' | 'sw';
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onChangeDraft: (patch: Partial<SignupDraftState>) => void;
  onCreateAccountAndDraft: (params: {
    ownerName: string;
    ownerPhone: string;
    ownerEmail: string;
    password: string;
    phoneVerifiedAt: string | null;
  }) => Promise<void>;
  onContinueAuthenticated: (params: {
    ownerName: string;
    ownerPhone: string;
    phoneVerifiedAt: string | null;
  }) => Promise<void>;
  onGoToSignIn: () => void;
}

export const Step1PhoneAndOwner: React.FC<Props> = ({
  draft,
  isAuthenticated,
  smsVerificationAvailable = true,
  language,
  t,
  colors,
  styles,
  onChangeDraft,
  onCreateAccountAndDraft,
  onContinueAuthenticated,
  onGoToSignIn,
}) => {
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [accountExists, setAccountExists] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isPhoneVerified = Boolean(draft.phoneVerifiedAt);
  const canProceedAccount = isPhoneVerified || !smsVerificationAvailable;
  const clearErr = (k: string) => setErrors((e) => ({ ...e, [k]: '' }));

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleSendOtp = async () => {
    const nextErrs: Record<string, string> = {};
    if (!draft.ownerName.trim()) nextErrs.ownerName = t('signupErrNameRequired');
    const norm = normalizeTanzaniaPhone(draft.ownerPhone);
    if (!norm) nextErrs.ownerPhone = t('signupErrPhoneInvalid');
    setErrors(nextErrs);
    if (Object.keys(nextErrs).length > 0) return;

    setIsSending(true);
    try {
      const res = await RestaurantSignupOtpService.sendOtp(norm!, language);
      if (!res.success) {
        if (res.cooldownRemainingSeconds) setCooldown(res.cooldownRemainingSeconds);
        setErrors({ ownerPhone: res.error || t('signupErrPhoneInvalid') });
        return;
      }
      onChangeDraft({ ownerPhone: norm! });
      setOtpSent(true);
      setCooldown(60);
      setErrors({});
    } finally {
      setIsSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    const norm = normalizeTanzaniaPhone(draft.ownerPhone);
    if (!norm) return setErrors({ ownerPhone: t('signupErrPhoneInvalid') });
    if (otpCode.trim().length < 6) return setErrors({ otpCode: t('signupErrOtpRequired') });

    setIsVerifying(true);
    try {
      const res = await RestaurantSignupOtpService.verifyOtp(norm, otpCode.trim());
      if (!res.success) {
        setErrors({ otpCode: res.error || t('signupErrOtpRequired') });
        return;
      }
      const verifiedAt = res.phoneVerifiedAt || new Date().toISOString();
      onChangeDraft({ ownerPhone: norm, phoneVerifiedAt: verifiedAt });
      setErrors({});

      if (res.accountExists && !isAuthenticated) {
        setAccountExists(true);
        return;
      }
      if (isAuthenticated) {
        setIsSaving(true);
        try {
          await onContinueAuthenticated({
            ownerName: draft.ownerName.trim(),
            ownerPhone: norm,
            phoneVerifiedAt: verifiedAt,
          });
        } catch (err: any) {
          setErrors({ form: err?.message || t('portalErrorTitle') });
        } finally {
          setIsSaving(false);
        }
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSubmitStep1 = async () => {
    const nextErrs: Record<string, string> = {};
    if (!draft.ownerName.trim()) nextErrs.ownerName = t('signupErrNameRequired');
    const norm = normalizeTanzaniaPhone(draft.ownerPhone);
    if (!norm) nextErrs.ownerPhone = t('signupErrPhoneInvalid');
    if (smsVerificationAvailable && !isPhoneVerified) nextErrs.ownerPhone = t('signupErrPhoneVerifyFirst');

    if (!isAuthenticated) {
      const checks = getPasswordChecks(password);
      if (!draft.ownerEmail.trim() || !draft.ownerEmail.includes('@')) {
        nextErrs.ownerEmail = t('signupErrEmailInvalid');
      }
      if (!checks.len || !checks.cases || !checks.num || !checks.sym) {
        nextErrs.password = t('signupErrPasswordWeak');
      }
      if (password !== confirmPassword) nextErrs.confirmPassword = t('signupErrPasswordMismatch');
    }

    setErrors(nextErrs);
    if (Object.keys(nextErrs).length > 0) return;

    setIsSaving(true);
    try {
      if (isAuthenticated) {
        await onContinueAuthenticated({
          ownerName: draft.ownerName.trim(),
          ownerPhone: norm!,
          phoneVerifiedAt: draft.phoneVerifiedAt || null,
        });
      } else {
        await onCreateAccountAndDraft({
          ownerName: draft.ownerName.trim(),
          ownerPhone: norm!,
          ownerEmail: draft.ownerEmail.trim().toLowerCase(),
          password,
          phoneVerifiedAt: draft.phoneVerifiedAt || null,
        });
      }
    } catch (err: any) {
      setErrors({ form: err?.message || t('portalErrorTitle') });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.stepTitle}>{t('signupStep1Title')}</Text>
      <Text style={styles.stepSub}>{t('signupStep1Sub')}</Text>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupOwnerNameLabel')}</Text>
        <TextInput
          style={[styles.input, errors.ownerName && styles.inputError]}
          value={draft.ownerName}
          onChangeText={(v) => {
            onChangeDraft({ ownerName: v });
            clearErr('ownerName');
          }}
          placeholder={t('signupOwnerNamePlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.ownerName && <Text style={styles.errorText}>{errors.ownerName}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupPhoneLabel')}</Text>
        <TextInput
          style={[styles.input, errors.ownerPhone && styles.inputError]}
          value={draft.ownerPhone}
          onChangeText={(v) => {
            onChangeDraft({ ownerPhone: v, phoneVerifiedAt: null });
            setOtpSent(false);
            setAccountExists(false);
            clearErr('ownerPhone');
          }}
          keyboardType="phone-pad"
          placeholder={t('signupPhonePlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.ownerPhone && <Text style={styles.errorText}>{errors.ownerPhone}</Text>}
      </View>

      {smsVerificationAvailable ? (
        <Step1OtpBox
          isPhoneVerified={isPhoneVerified}
          otpSent={otpSent}
          otpCode={otpCode}
          cooldown={cooldown}
          isSending={isSending}
          isVerifying={isVerifying}
          otpError={errors.otpCode}
          t={t}
          colors={colors}
          styles={styles}
          onChangeOtpCode={(v) => { setOtpCode(v); clearErr('otpCode'); }}
          onSendOtp={handleSendOtp}
          onVerifyOtp={handleVerifyOtp}
        />
      ) : (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>{translate('signup.p36.smsUnavailableNote', language)}</Text>
        </View>
      )}

      {accountExists && !isAuthenticated && (
        <View style={styles.warningBox}>
          <Text style={styles.bannerTitle}>{t('signupPhoneExistsTitle')}</Text>
          <Text style={styles.warningText}>{t('signupPhoneExistsSub')}</Text>
          <TouchableOpacity style={styles.primaryBtn} onPress={onGoToSignIn}>
            <Text style={styles.primaryBtnText}>{t('signupSignInBtn')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {canProceedAccount && !isAuthenticated && !accountExists && (
        <Step1AccountFields
          ownerEmail={draft.ownerEmail}
          password={password}
          confirmPassword={confirmPassword}
          errors={errors}
          t={t}
          colors={colors}
          styles={styles}
          onChangeEmail={(v) => { onChangeDraft({ ownerEmail: v }); clearErr('ownerEmail'); }}
          onChangePassword={(v) => { setPassword(v); clearErr('password'); }}
          onChangeConfirmPassword={(v) => { setConfirmPassword(v); clearErr('confirmPassword'); }}
        />
      )}

      {!!errors.form && <Text style={styles.errorText}>{errors.form}</Text>}

      {canProceedAccount && !accountExists && (
        <TouchableOpacity
          style={[styles.primaryBtn, isSaving && { opacity: 0.7 }]}
          onPress={handleSubmitStep1}
          disabled={isSaving}
        >
          {isSaving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.primaryBtnText}>
              {isPhoneVerified
                ? t('signupCreateAndContinue')
                : translate('signup.p36.continueWithoutSms', language)}
            </Text>
          )}
        </TouchableOpacity>
      )}

      {!isAuthenticated && (
        <TouchableOpacity onPress={onGoToSignIn} style={{ alignSelf: 'center', paddingVertical: 6 }}>
          <Text style={styles.editLink}>{t('signupAlreadyHaveAccount')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};
