import React, { useMemo, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useRestaurantSignupFlow } from '../../hooks/useRestaurantSignupFlow';
import { createSignupStyles } from '../../components/restaurant-signup/signupStyles';
import { Step1PhoneAndOwner } from '../../components/restaurant-signup/Step1PhoneAndOwner';
import { Step2BusinessDetails } from '../../components/restaurant-signup/Step2BusinessDetails';
import { Step3LocationPin } from '../../components/restaurant-signup/Step3LocationPin';
import { Step4DocumentsUpload } from '../../components/restaurant-signup/Step4DocumentsUpload';
import { Step5StoreEvidence } from '../../components/restaurant-signup/Step5StoreEvidence';
import { Step5ReviewSubmit } from '../../components/restaurant-signup/Step5ReviewSubmit';
import { translate } from '../../i18n/translate';

export default function RegisterRestaurantScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createSignupStyles(colors), [colors]);
  const { language, setLanguage, t } = useLanguage();
  const { showToast } = useToast();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const handleSubmitted = useCallback(() => {
    showToast({ message: t('signupSubmitSuccessToast'), type: 'success' });
    router.replace('/partner/application' as any);
  }, [router, showToast, t]);

  const flow = useRestaurantSignupFlow(handleSubmitted);

  if (flow.isLoadingDraft) {
    return (
      <SafeAreaView style={[styles.safeArea, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <TouchableOpacity accessibilityLabel="Action"
            style={styles.backIconBtn}
            onPress={() => (flow.step > 1 ? flow.setStep((flow.step - 1) as any) : router.replace('/'))}
            accessibilityRole="button"
          >
            <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.langToggleBtn}
            onPress={() => setLanguage(lang === 'sw' ? 'en' : 'sw')}
            accessibilityRole="button"
          >
            <Text style={styles.langToggleText}>{translate("signup.registerrestaurant.kiswahili", lang)}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerBlock}>
          <Text style={styles.headerTitle}>{t('signupHeaderTitle')}</Text>
          <Text style={styles.headerSub}>{translate('signup.p36.timeEstimate', lang)}</Text>
        </View>

        <View style={styles.progressRow}>
          <Text style={styles.progressLabel}>
            {t('signupStepOf')} {flow.step} / 4
          </Text>
          <View style={styles.progressBarTrack}>
            <View style={[styles.progressBarFill, { width: `${(flow.step / 4) * 100}%` }]} />
          </View>
          {flow.isSaving ? (
            <Text style={styles.savedBadge}>{t('signupSavingDraft')}</Text>
          ) : flow.savedIndicator ? (
            <Text style={styles.savedBadge}>{t('signupSavedOnServer')}</Text>
          ) : null}
        </View>

        {flow.hasResumableDraft && (
          <View style={styles.bannerCard}>
            <Text style={styles.bannerTitle}>{t('signupContinueDraftTitle')}</Text>
            <Text style={styles.bannerSub}>
              {flow.draft.rejectionReason ? flow.draft.rejectionReason : t('signupContinueDraftSub')}
            </Text>
          </View>
        )}

        {flow.step === 1 && (
          <Step1PhoneAndOwner
            draft={flow.draft}
            isAuthenticated={flow.isAuthenticated}
            smsVerificationAvailable={flow.smsVerificationAvailable}
            language={lang}
            t={t}
            colors={colors}
            styles={styles}
            onChangeDraft={flow.onChangeDraft}
            onCreateAccountAndDraft={flow.handleCreateAccountAndDraft}
            onContinueAuthenticated={flow.handleContinueAuthenticated}
            onGoToSignIn={() => router.replace('/auth/login?type=restaurant')}
          />
        )}

        {flow.step === 2 && (
          <View style={{ gap: 16 }}>
            <Step2BusinessDetails
              draft={flow.draft}
              isSaving={flow.isSaving}
              t={t}
              colors={colors}
              styles={styles}
              onChangeDraft={flow.onChangeDraft}
              onBack={() => flow.setStep(1)}
              onNext={() => flow.persistServerDraft(3)}
              hideFooter
            />
            <Step3LocationPin
              draft={flow.draft}
              isSaving={flow.isSaving}
              language={lang}
              t={t}
              colors={colors}
              styles={styles}
              onChangeDraft={flow.onChangeDraft}
              onBack={() => flow.setStep(1)}
              onNext={() => flow.persistServerDraft(3)}
            />
          </View>
        )}

        {flow.step === 3 && (
          <View style={{ gap: 16 }}>
            <Step4DocumentsUpload
              draft={flow.draft}
              userId={flow.userId}
              docs={flow.docs}
              docRequirements={flow.docRequirements}
              language={lang}
              isSaving={flow.isSaving}
              t={t}
              colors={colors}
              styles={styles}
              onUpdateDocSlot={flow.onUpdateDocSlot}
              onChangeDraft={flow.onChangeDraft}
              onBack={() => flow.setStep(2)}
              onNext={() => flow.persistServerDraft(4)}
              hideFooter
            />
            <Step5StoreEvidence
              applicationId={flow.draft.applicationId}
              userId={flow.userId}
              evidence={flow.evidence}
              isSaving={flow.isSaving}
              t={t}
              colors={colors}
              styles={styles}
              onUpdateSlot={flow.onUpdateEvidenceSlot}
              onBack={() => flow.setStep(2)}
              onNext={() => flow.persistServerDraft(4)}
            />
          </View>
        )}

        {flow.step === 4 && (
          <Step5ReviewSubmit
            draft={flow.draft}
            docs={flow.docs}
            evidence={flow.evidence}
            isSubmitting={flow.isSubmitting}
            language={lang}
            t={t}
            colors={colors}
            styles={styles}
            onJumpToStep={flow.setStep}
            onBack={() => flow.setStep(3)}
            onSubmit={flow.handleSubmitApplication}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
