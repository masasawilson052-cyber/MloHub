import { formatDateTime } from '../../utils/format';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { isPartnerOnlyApp } from '../../lib/appVariant';
import { ApplicationRepository } from '../../repositories/applications.repository';
import { listDocumentsForApplication } from '../../services/MerchantVerificationService';
import { listStoreEvidenceForApplication } from '../../services/StoreEvidenceService';
import {
  RestaurantApplication,
  RestaurantVerificationDocument,
  StoreEvidenceKind,
} from '../../types/domain';
import { createSignupStyles } from '../../components/restaurant-signup/signupStyles';
import { Step5StoreEvidence } from '../../components/restaurant-signup/Step5StoreEvidence';
import { ApplicationTimelineCard } from '../../components/restaurant-signup/ApplicationTimelineCard';
import { PartnerChangesFixCard } from '../../components/restaurant-signup/PartnerChangesFixCard';
import {
  StoreEvidenceSlotMap,
  StoreEvidenceSlotStatus,
  EMPTY_EVIDENCE_MAP,
  STORE_EVIDENCE_SPECS,
} from '../../components/restaurant-signup/signupTypes';
import { translate } from '../../i18n/translate';

export default function PartnerApplicationStatusScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createSignupStyles(colors), [colors]);
  const { language, setLanguage, t } = useLanguage();
  const { user, isAuthenticated, isAuthLoading, refreshProfile, switchWorkspace, logout } = useAuth();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [app, setApp] = useState<RestaurantApplication | null>(null);
  const [docs, setDocs] = useState<RestaurantVerificationDocument[]>([]);
  const [evidence, setEvidence] = useState<StoreEvidenceSlotMap>(EMPTY_EVIDENCE_MAP);
  const [loadError, setLoadError] = useState('');

  const handleUpdateEvidenceSlot = useCallback(
    (kind: StoreEvidenceKind, patch: StoreEvidenceSlotStatus) => {
      setEvidence((prev) => ({ ...prev, [kind]: patch }));
    },
    []
  );

  const loadStatus = useCallback(
    async (isManual = false) => {
      if (!isAuthenticated || !user) {
        setLoading(false);
        return;
      }
      if (isManual) setRefreshing(true);
      setLoadError('');
      try {
        if (refreshProfile) await refreshProfile().catch(() => {});
        const myApps = await ApplicationRepository.listMine(user.email);
        const latest = myApps[0] || null;
        setApp(latest);
        if (latest) {
          const [fetchedDocs, fetchedEv] = await Promise.all([
            listDocumentsForApplication(latest.id).catch(() => []),
            listStoreEvidenceForApplication(latest.id).catch(() => []),
          ]);
          setDocs(fetchedDocs);
          const nextEv: StoreEvidenceSlotMap = { ...EMPTY_EVIDENCE_MAP };
          for (const spec of STORE_EVIDENCE_SPECS) {
            const match = [...fetchedEv].reverse().find((e) => e.kind === spec.kind);
            if (match) nextEv[spec.kind] = { state: 'UPLOADED', progress: 100, evidence: match };
          }
          setEvidence(nextEv);
        } else {
          setDocs([]);
          setEvidence(EMPTY_EVIDENCE_MAP);
        }
      } catch (err: any) {
        setLoadError(err?.message || t('portalErrorTitle'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAuthenticated, user, refreshProfile, t]
  );

  useEffect(() => {
    if (!isAuthLoading) void loadStatus(false);
  }, [isAuthLoading, loadStatus]);

  if (isAuthLoading || loading) {
    return (
      <SafeAreaView style={[styles.safeArea, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.card}>
            <Text style={styles.stepTitle}>{t('appStatusPageTitle')}</Text>
            <Text style={styles.stepSub}>{t('signupPhoneExistsSub')}</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/auth/login?type=restaurant')}>
              <Text style={styles.primaryBtnText}>{t('signupSignInBtn')}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const rejectedDocs = docs.filter((d) => d.verificationStatus === 'REJECTED');

  const handleOpenPortal = async () => {
    if (app?.restaurantId && switchWorkspace) {
      await switchWorkspace('RESTAURANT_OWNER', app.restaurantId).catch(() => {});
    }
    router.replace('/restaurant-portal');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.topBar}>
          <Text style={styles.headerTitle}>{t('appStatusPageTitle')}</Text>
          <TouchableOpacity style={styles.langToggleBtn} onPress={() => setLanguage(lang === 'sw' ? 'en' : 'sw')}>
            <Text style={styles.langToggleText}>{translate("signup.registerrestaurant.kiswahili", lang)}</Text>
          </TouchableOpacity>
        </View>

        {!!loadError && <Text style={styles.errorText}>{loadError}</Text>}

        {!app ? (
          <View style={styles.card}>
            <Text style={styles.stepTitle}>{t('appStatusNoAppTitle')}</Text>
            <Text style={styles.stepSub}>{t('appStatusNoAppSub')}</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/auth/register-restaurant')}>
              <Text style={styles.primaryBtnText}>{t('appStatusStartBtn')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.stepTitle}>{app.businessName || t('signupHeaderTitle')}</Text>
              <Text style={styles.helperText}>
                {t('appStatusRefLabel')}: {app.id}
              </Text>
              {app.submittedAt ? (
                <Text style={styles.helperText}>
                  {t('appStatusSubmittedAtLabel')}: {formatDateTime(app.submittedAt, 'en')}
                </Text>
              ) : null}

              {app.status === 'DRAFT' && (
                <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/auth/register-restaurant')}>
                  <Ionicons name="create-outline" size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>{t('signupContinueDraftBtn')}</Text>
                </TouchableOpacity>
              )}

              {app.status === 'CHANGES_REQUESTED' && (
                <PartnerChangesFixCard
                  applicationId={app.id}
                  userId={user?.id || ''}
                  items={
                    (app.requestedChangeItems && app.requestedChangeItems.length > 0)
                      ? app.requestedChangeItems
                      : rejectedDocs.map((d) => ({
                          kind: 'DOCUMENT' as const,
                          key: d.documentType,
                          item_id: d.id,
                          reason: d.rejectionReason || t('appStatusStepChangesDesc'),
                        }))
                  }
                  fallbackReason={app.rejectionReason}
                  language={lang}
                  t={t}
                  colors={colors}
                  styles={styles}
                  onResubmitted={() => loadStatus(true)}
                  onOpenFullForm={() => router.replace('/auth/register-restaurant')}
                />
              )}

              {app.status === 'REJECTED' && (
                <View style={[styles.warningBox, { borderColor: colors.danger, backgroundColor: colors.dangerSoft }]}>
                  <Text style={[styles.bannerTitle, { color: colors.danger }]}>{t('appStatusRejectedTitle')}</Text>
                  {app.rejectionReason ? <Text style={styles.errorText}>{app.rejectionReason}</Text> : null}
                </View>
              )}
            </View>

            <ApplicationTimelineCard status={app.status} t={t} colors={colors} styles={styles} />

            {app.status !== 'REJECTED' && (
              <Step5StoreEvidence
                applicationId={app.id}
                userId={user?.id || ''}
                evidence={evidence}
                embedded={true}
                t={t}
                colors={colors}
                styles={styles}
                onUpdateSlot={handleUpdateEvidenceSlot}
              />
            )}

            {app.status === 'APPROVED' && (
              <View style={styles.card}>
                <Text style={styles.stepTitle}>{t('appStatusSetupChecklistTitle')}</Text>
                {[
                  t('appStatusSetupBranch'),
                  t('appStatusSetupHours'),
                  t('appStatusSetupMenu'),
                  t('appStatusSetupPayout'),
                ].map((label) => (
                  <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="ellipse-outline" size={18} color={colors.primary} />
                    <Text style={styles.reviewValue}>{label}</Text>
                  </View>
                ))}
                <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleOpenPortal()}>
                  <Text style={styles.primaryBtnText}>{t('appStatusOpenPortalBtn')}</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.footerRow}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => void loadStatus(true)}
                disabled={refreshing}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={styles.secondaryBtnText}>{t('appStatusRefresh')}</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={async () => {
                  if (isPartnerOnlyApp()) {
                    await logout();
                    router.replace('/auth/login?type=restaurant');
                    return;
                  }
                  router.replace('/');
                }}
              >
                <Text style={styles.secondaryBtnText}>
                  {isPartnerOnlyApp() ? t('appStatusSignOutBtn') : t('appStatusBackHomeBtn')}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
