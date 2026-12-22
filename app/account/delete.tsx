import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { DeletionPreview } from '../../components/profile/DeletionPreview';
import { DeletionPreviewData, mapDeletionPreview } from '../../components/profile/profileHelpers';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import { sendPhoneLoginOtp, verifyPhoneLoginOtp } from '../../services/phoneAuth.service';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

type AccountType = 'CUSTOMER' | 'RESTAURANT';
type DeleteStep = 'PHONE' | 'OTP' | 'CONFIRM' | 'DONE';

export default function PublicAccountDeleteScreen() {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const router = useRouter();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const [accountType, setAccountType] = useState<AccountType>('CUSTOMER');
  const [step, setStep] = useState<DeleteStep>('PHONE');
  const [phone, setPhone] = useState('');
  const [e164Phone, setE164Phone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState('');
  const [preview, setPreview] = useState<DeletionPreviewData | null>(null);

  const loadDeletionPreview = async () => {
    try {
      const { data } = await supabase.rpc('get_my_account_deletion_preview');
      if (data) setPreview(mapDeletionPreview(data));
    } catch {
      // ignore if unauthenticated
    }
  };

  const handleSendOtp = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await sendPhoneLoginOtp(phone, lang);
      if (!res.ok) {
        setErrorMsg(res.error || t('phoneAuthPhoneInvalid'));
        return;
      }
      setE164Phone(res.e164Phone || phone);
      setStep('OTP');
    } catch (err: any) {
      setErrorMsg(err?.message || t('phoneAuthPhoneInvalid'));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await verifyPhoneLoginOtp(e164Phone, otpCode.trim());
      if (!res.ok) {
        setErrorMsg(res.error || t('accountDelete.invalidOtp'));
        return;
      }
      setStep('CONFIRM');
      void loadDeletionPreview();
    } catch (err: any) {
      setErrorMsg(err?.message || t('accountDelete.invalidOtp'));
    } finally {
      setBusy(false);
    }
  };

  const handleCustomerDelete = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setErrorMsg(t('accountDelete.typeDeleteHint'));
      return;
    }
    setErrorMsg(null);
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('delete_my_account_secure', {
        p_confirmation: 'DELETE',
      });
      if (error) throw new Error(error.message);
      await supabase.auth.signOut().catch(() => {});
      const isScheduled = String((data as any)?.status || '').toUpperCase() === 'SCHEDULED';
      setDoneMessage(isScheduled ? t('deletePreviewScheduledMsg') : t('accountDelete.customerDone'));
      setStep('DONE');
    } catch (err: any) {
      setErrorMsg(err?.message || t('accountDelete.failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleRestaurantRequest = async () => {
    if (restaurantName.trim().length < 2) {
      setErrorMsg(t('accountDelete.restaurantNameRequired'));
      return;
    }
    setErrorMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.rpc('submit_restaurant_deletion_request_secure', {
        p_restaurant_name: restaurantName.trim(),
        p_contact_phone: e164Phone || phone,
        p_reason: reason.trim() || null,
      });
      if (error) throw new Error(error.message);
      setDoneMessage(t('accountDelete.restaurantDone'));
      setStep('DONE');
      showToast({ type: 'success', message: t('accountDelete.restaurantDone') });
    } catch (err: any) {
      setErrorMsg(err?.message || t('accountDelete.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('restPageBack')} onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {t('accountDelete.title')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {t('accountDelete.subtitle')}
        </Text>

        {step !== 'DONE' && (
          <View style={styles.typeRow}>
            {(['CUSTOMER', 'RESTAURANT'] as const).map((kind) => {
              const active = accountType === kind;
              return (
                <TouchableOpacity
                  key={kind}
                  accessibilityRole="button"
                  style={[
                    styles.typeBtn,
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primarySoft : colors.card,
                    },
                  ]}
                  onPress={() => setAccountType(kind)}
                >
                  <Text style={[styles.typeText, { color: active ? colors.primary : colors.textPrimary }]}>
                    {kind === 'CUSTOMER' ? t('accountDelete.customerTab') : t('accountDelete.restaurantTab')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {errorMsg ? (
          <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
          </View>
        ) : null}

        {step === 'PHONE' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{t('accountDelete.phoneLabel')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+255712345678"
              placeholderTextColor={colors.inputPlaceholder}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={() => void handleSendOtp()}
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  {t('accountDelete.sendOtp')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {step === 'OTP' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>
              {t('accountDelete.otpLabel', { phone: e164Phone })}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={otpCode}
              onChangeText={setOtpCode}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="123456"
              placeholderTextColor={colors.inputPlaceholder}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={() => void handleVerifyOtp()}
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  {t('accountDelete.verifyOtp')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {step === 'CONFIRM' && accountType === 'CUSTOMER' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.danger }]}>
            {preview ? <DeletionPreview preview={preview} /> : null}
            <Text style={[styles.label, { color: colors.danger }]}>{t('accountDelete.confirmHeading')}</Text>
            <Text style={[styles.desc, { color: colors.textSecondary }]}>{t('deletePreviewWarning')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={confirmText}
              onChangeText={setConfirmText}
              autoCapitalize="characters"
              placeholder="DELETE"
              placeholderTextColor={colors.inputPlaceholder}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy || Boolean(preview?.blocked)}
              style={[styles.primaryBtn, { backgroundColor: colors.danger, opacity: busy || preview?.blocked ? 0.5 : 1 }]}
              onPress={() => void handleCustomerDelete()}
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  {t('accountDelete.confirmDeleteBtn')}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.primaryBtn, { backgroundColor: colors.surfaceMuted }]}
              onPress={() => router.back()}
            >
              <Text style={[styles.primaryBtnText, { color: colors.textPrimary }]}>
                {t('deleteKeepAccountBtn')}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {step === 'CONFIRM' && accountType === 'RESTAURANT' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{t('accountDelete.restaurantHeading')}</Text>
            <Text style={[styles.desc, { color: colors.textSecondary }]}>{t('accountDelete.restaurantTimeline')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={restaurantName}
              onChangeText={setRestaurantName}
              placeholder={t('accountDelete.restaurantNamePlaceholder')}
              placeholderTextColor={colors.inputPlaceholder}
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={reason}
              onChangeText={setReason}
              placeholder={t('accountDelete.reasonPlaceholder')}
              placeholderTextColor={colors.inputPlaceholder}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={() => void handleRestaurantRequest()}
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  {t('accountDelete.submitRestaurantBtn')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {step === 'DONE' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.success }]}>
            <Ionicons name="checkmark-circle" size={36} color={colors.success} />
            <Text style={[styles.desc, { color: colors.textPrimary }]}>{doneMessage}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1 },
  backBtn: { padding: 4 },
  headerTitle: { ...Typography.heading3, fontWeight: '700' },
  content: { padding: Spacing.md, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' },
  subtitle: { ...Typography.bodySmall },
  typeRow: { flexDirection: 'row', gap: 10 },
  typeBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1.5, alignItems: 'center' },
  typeText: { ...Typography.bodySmall, fontWeight: '700' },
  card: { padding: Spacing.md, borderRadius: 14, borderWidth: 1, gap: 12 },
  label: { ...Typography.bodySmall, fontWeight: '700' },
  desc: { ...Typography.bodySmall, lineHeight: 20 },
  input: { borderWidth: 1, borderRadius: 10, padding: 12, ...Typography.bodySmall },
  primaryBtn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryBtnText: { ...Typography.bodySmall, fontWeight: '700' },
  errorBox: { padding: 12, borderRadius: 10, borderWidth: 1 },
  errorText: { ...Typography.bodySmall, fontWeight: '600' },
});
