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
import { RestaurantApplication, RestaurantVerificationDocument } from '../../types/domain';
import { createSignupStyles } from '../../components/restaurant-signup/signupStyles';

const TIMELINE_ORDER = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'] as const;

function resolveStepIndex(status: string): number {
  if (status === 'DRAFT') return 0;
  if (status === 'SUBMITTED' || status === 'PENDING') return 1;
  if (status === 'UNDER_REVIEW') return 2;
  if (status === 'CHANGES_REQUESTED') return 3;
  if (status === 'APPROVED') return 4;
  return 1;
}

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
  const [loadError, setLoadError] = useState('');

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
          const fetchedDocs = await listDocumentsForApplication(latest.id).catch(() => []);
          setDocs(fetchedDocs);
        } else {
          setDocs([]);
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

  const activeIdx = app ? resolveStepIndex(app.status) : 0;
  const rejectedDocs = docs.filter((d) => d.verificationStatus === 'REJECTED');

  const timelineItems = [
    { key: 'DRAFT', title: t('appStatusStepDraft'), desc: t('appStatusStepDraftDesc') },
    { key: 'SUBMITTED', title: t('appStatusStepSubmitted'), desc: t('appStatusStepSubmittedDesc') },
    { key: 'UNDER_REVIEW', title: t('appStatusStepUnderReview'), desc: t('appStatusStepUnderReviewDesc') },
    { key: 'CHANGES_REQUESTED', title: t('appStatusStepChanges'), desc: t('appStatusStepChangesDesc') },
    { key: 'APPROVED', title: t('appStatusStepApproved'), desc: t('appStatusStepApprovedDesc') },
  ];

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
            <Text style={styles.langToggleText}>{lang === 'sw' ? 'English' : 'Kiswahili'}</Text>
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
                  {t('appStatusSubmittedAtLabel')}: {new Date(app.submittedAt).toLocaleString()}
                </Text>
              ) : null}

              {app.status === 'DRAFT' && (
                <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/auth/register-restaurant')}>
                  <Ionicons name="create-outline" size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>{t('signupContinueDraftBtn')}</Text>
                </TouchableOpacity>
              )}

              {app.status === 'CHANGES_REQUESTED' && (
                <View style={styles.warningBox}>
                  <Text style={styles.bannerTitle}>{t('appStatusChangesBoxTitle')}</Text>
                  {app.rejectionReason ? <Text style={styles.warningText}>• {app.rejectionReason}</Text> : null}
                  {rejectedDocs.map((d) => (
                    <Text key={d.id} style={styles.warningText}>
                      • {d.documentType}: {d.rejectionReason || t('appStatusStepChangesDesc')}
                    </Text>
                  ))}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { marginTop: 6 }]}
                    onPress={() => router.replace('/auth/register-restaurant')}
                  >
                    <Text style={styles.primaryBtnText}>{t('appStatusFixAndContinueBtn')}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {app.status === 'REJECTED' && (
                <View style={[styles.warningBox, { borderColor: colors.danger, backgroundColor: colors.dangerSoft }]}>
                  <Text style={[styles.bannerTitle, { color: colors.danger }]}>{t('appStatusRejectedTitle')}</Text>
                  {app.rejectionReason ? <Text style={styles.errorText}>{app.rejectionReason}</Text> : null}
                </View>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.label}>{t('appStatusTimelineTitle')}</Text>
              {timelineItems.map((item, idx) => {
                if (item.key === 'CHANGES_REQUESTED' && app.status !== 'CHANGES_REQUESTED') return null;
                const isDone =
                  app.status === 'APPROVED'
                    ? true
                    : item.key === 'CHANGES_REQUESTED'
                    ? app.status === 'CHANGES_REQUESTED'
                    : idx < activeIdx;
                const isCurrent = TIMELINE_ORDER[activeIdx] === item.key;

                return (
                  <View key={item.key} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                    <Ionicons
                      name={isDone ? 'checkmark-circle' : isCurrent ? 'radio-button-on' : 'ellipse-outline'}
                      size={22}
                      color={
                        item.key === 'CHANGES_REQUESTED' && isCurrent
                          ? colors.warning
                          : isDone
                          ? colors.success
                          : isCurrent
                          ? colors.primary
                          : colors.textMuted
                      }
                    />
                    <View style={{ flex: 1, gap: 2, paddingBottom: 10 }}>
                      <Text style={[styles.label, (isDone || isCurrent) && { color: colors.textPrimary }]}>
                        {item.title}
                      </Text>
                      <Text style={styles.helperText}>{item.desc}</Text>
                    </View>
                  </View>
                );
              })}
            </View>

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
