import { Typography } from '../../../theme/typography';
import { formatDateOnly } from '../../../utils/format';
import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { isPartnerOnlyApp } from '../../../lib/appVariant';
import { ApplicationRepository } from '../../../repositories';
import { RestaurantVerificationDocument, VerificationDocumentType } from '../../../types/domain';
import { PortalStyles } from './portalStyles';
import { PortalGateDocChecklist } from './PortalGateDocChecklist';
import { translate } from '../../../i18n/translate';

interface Props {
  access: any;
  checkingApp: boolean;
  userApp: any | null;
  setUserApp: (app: any) => void;
  portalDocs: RestaurantVerificationDocument[];
  isUploadingDocType: string | null;
  onUploadPortalDoc: (docType: VerificationDocumentType) => void;
  authUser: any;
  refreshProfile?: () => Promise<any>;
  switchWorkspace?: (workspace: any, restaurantId?: string) => Promise<any>;
  logout: () => Promise<any>;
  router: any;
  language: string;
  t: (key: any) => string;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  colors: ThemeColors;
  styles: PortalStyles;
}

export const PortalAccessGate: React.FC<Props> = ({
  access,
  checkingApp,
  userApp,
  setUserApp,
  portalDocs,
  isUploadingDocType,
  onUploadPortalDoc,
  authUser,
  refreshProfile,
  switchWorkspace,
  logout,
  router,
  language,
  t,
  showToast,
  colors,
  styles,
}) => {
  const refreshAppStatus = async (notifyPending = false) => {
    try {
      if (refreshProfile) await refreshProfile();
      const myApps = await ApplicationRepository.listMine(authUser?.email);
      const latest = myApps.find((a) => a.id === userApp?.id) || myApps[0];
      if (latest?.status === 'APPROVED') {
        if (refreshProfile) await refreshProfile();
        if (latest.restaurantId && switchWorkspace) {
          await switchWorkspace('RESTAURANT_OWNER', latest.restaurantId);
        }
      } else if (latest && (latest.status === 'REJECTED' || latest.status === 'CHANGES_REQUESTED' || !notifyPending)) {
        setUserApp(latest);
      } else if (notifyPending) {
        showToast({ message: t('portalAppStillUnderReview'), type: 'info' });
      }
    } catch (e: any) {
      if (notifyPending) showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
    }
  };

  if (access.status === 'LOADING' || checkingApp) {
    return (
      <SafeAreaView style={styles.gateContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.gateSubtitle}>{translate("portal.ui.loadingRestaurantPortal")}</Text>
      </SafeAreaView>
    );
  }

  if (access.status === 'UNAUTHENTICATED') {
    return (
      <SafeAreaView style={styles.gateContainer}>
        <View style={styles.gateCard}>
          <Ionicons name="lock-closed-outline" size={54} color={colors.primary} />
          <Text style={styles.gateTitle}>{translate("common.ui.signInRequired")}</Text>
          <Text style={styles.gateSubtitle}>{translate("portal.ui.youMustSignInTo")}</Text>
          <TouchableOpacity style={styles.gatePrimaryBtn} onPress={() => router.replace('/auth/login?type=restaurant')}>
            <Text style={styles.gatePrimaryBtnText}>{translate("portal.ui.signInAsRestaurant")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
            <Text style={styles.gateSecondaryBtnText}>{translate("portal.ui.backToHome")}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (access.status !== 'AUTHORIZED' && userApp) {
    if (userApp.status === 'REJECTED') {
      return (
        <SafeAreaView style={styles.gateContainer}>
          <View style={styles.gateCard}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <Ionicons name="close-circle-outline" size={38} color={colors.error} />
            </View>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>{translate("portal.ui.applicationRejected")}</Text>
            <Text style={styles.gateTitle}>"{userApp.businessName}"</Text>
            <Text style={styles.gateSubtitle}>{translate("portal.ui.yourRestaurantRegistrationApplicationWas")}</Text>
            <View style={{ width: '100%', backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.danger, borderRadius: 12, padding: 14, marginBottom: 18 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger, marginBottom: 4 }}>
                {translate("restaurant.portalAccessGate.administratorFeedback", language)}
              </Text>
              <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.danger, lineHeight: 19, fontWeight: '600' }}>
                {userApp.rejectionReason || 'Taarifa za biashara hazijakidhi vigezo vya usajili wa MloHub.'}
              </Text>
            </View>
            <TouchableOpacity style={[styles.gatePrimaryBtn, { marginBottom: 8 }]} onPress={() => router.replace('/auth/register-restaurant')}>
              <Text style={styles.gatePrimaryBtnText}>{translate("portal.ui.editAndResubmitApplication")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.gateSecondaryBtn, { marginBottom: 6 }]} onPress={() => void refreshAppStatus(false)}>
              <Text style={styles.gateSecondaryBtnText}>{t('portalRefreshStatus')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
              <Text style={styles.gateSecondaryBtnText}>{translate("common.ui.backToHome")}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      );
    }

    if (userApp.status === 'CHANGES_REQUESTED' || (userApp.notes && userApp.notes.includes('[CHANGES_REQUESTED]'))) {
      const feedbackNotes =
        userApp.rejectionReason ||
        userApp.notes?.replace('[CHANGES_REQUESTED]', '').trim() ||
        'Tafadhali rekebisha nyaraka au taarifa za maombi yako kama ilivyoelekezwa na msimamizi.';

      return (
        <SafeAreaView style={styles.gateContainer}>
          <View style={styles.gateCard}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <Ionicons name="alert-circle-outline" size={38} color={colors.warning} />
            </View>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.warning, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>{translate("portal.ui.revisionRequested")}</Text>
            <Text style={styles.gateTitle}>"{userApp.businessName}"</Text>
            <Text style={styles.gateSubtitle}>{translate("portal.ui.mlohubReviewedYourApplicationAnd")}</Text>
            <View style={{ width: '100%', backgroundColor: colors.warningSoft, borderWidth: 1.5, borderColor: colors.warning, borderRadius: 12, padding: 14, marginBottom: 18 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.warning, marginBottom: 4 }}>
                {translate("restaurant.portalAccessGate.administratorFeedback2", language)}
              </Text>
              <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.warning, lineHeight: 19, fontWeight: '700' }}>{feedbackNotes}</Text>
            </View>

            <PortalGateDocChecklist
              title="NYARAKA ZA UTHIBITISHO (MAREKEBISHO)"
              colors={colors}
              portalDocs={portalDocs}
              isUploadingDocType={isUploadingDocType}
              onUploadDoc={onUploadPortalDoc}
            />

            <TouchableOpacity style={[styles.gatePrimaryBtn, { marginBottom: 8 }]} onPress={() => router.replace('/auth/register-restaurant')}>
              <Text style={styles.gatePrimaryBtnText}>{translate("portal.ui.editOtherApplicationDetails")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.gateSecondaryBtn, { marginBottom: 6 }]} onPress={() => void refreshAppStatus(false)}>
              <Text style={styles.gateSecondaryBtnText}>{t('portalRefreshStatus')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
              <Text style={styles.gateSecondaryBtnText}>{translate("common.ui.backToHome")}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <SafeAreaView style={styles.gateContainer}>
        <View style={styles.gateCard}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Ionicons name="time-outline" size={36} color={colors.warning} />
          </View>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.warning, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>{translate("portal.ui.underAdminReview")}</Text>
          <Text style={styles.gateTitle}>"{userApp.businessName}"</Text>
          <Text style={styles.gateSubtitle}>{translate("portal.ui.yourRestaurantApplicationHasBeen")}</Text>
          <View style={{ width: '100%', backgroundColor: colors.appBackground, borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: colors.border, gap: 4 }}>
            <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
              <Text style={{ fontWeight: '700' }}>{translate("portal.ui.applicationReference")}{' '}</Text>{userApp.id}
            </Text>
            <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
              <Text style={{ fontWeight: '700' }}>{translate("portal.ui.currentStatus")}{' '}</Text>{userApp.status}
            </Text>
            {userApp.createdAt && (
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                <Text style={{ fontWeight: '700' }}>{translate("portal.ui.submittedDate")}{' '}</Text>{formatDateOnly(userApp.createdAt, 'en')}
              </Text>
            )}
          </View>

          <PortalGateDocChecklist
            title="NYARAKA ZA UTHIBITISHO (GATE A)"
            colors={colors}
            portalDocs={portalDocs}
            isUploadingDocType={isUploadingDocType}
            onUploadDoc={onUploadPortalDoc}
          />

          <TouchableOpacity style={[styles.gatePrimaryBtn, { marginBottom: 8 }]} onPress={() => void refreshAppStatus(true)}>
            <Text style={styles.gatePrimaryBtnText}>{t('portalRefreshStatus')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
            <Text style={styles.gateSecondaryBtnText}>{t('portalGoHome')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (access.status === 'DENIED') {
    return (
      <SafeAreaView style={styles.gateContainer}>
        <View style={styles.gateCard}>
          <Ionicons name="shield-outline" size={54} color={colors.error} />
          <Text style={styles.gateTitle}>{translate("portal.ui.accessDenied")}</Text>
          <Text style={styles.gateSubtitle}>{translate("portal.ui.thisAccountIsRegisteredAs")}</Text>
          <TouchableOpacity
            style={styles.gatePrimaryBtn}
            onPress={async () => {
              if (isPartnerOnlyApp()) {
                await logout();
                router.replace('/auth/login?type=restaurant');
                return;
              }
              router.replace('/');
            }}
          >
            <Text style={styles.gatePrimaryBtnText}>{isPartnerOnlyApp() ? t('portalSignOut') : t('portalGoHome')}</Text>
          </TouchableOpacity>
          {!isPartnerOnlyApp() && (
            <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/(tabs)/profile')}>
              <Text style={styles.gateSecondaryBtnText}>{translate("portal.ui.viewMyProfile")}</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (access.status === 'CUSTOMER_WORKSPACE') {
    return (
      <SafeAreaView style={styles.gateContainer}>
        <View style={styles.gateCard}>
          <Ionicons name="storefront-outline" size={54} color={colors.primary} />
          <Text style={styles.gateTitle}>{translate("portal.ui.customerMode")}</Text>
          <Text style={styles.gateSubtitle}>{translate("portal.ui.youAreCurrentlyInCustomer")}</Text>
          {(access.availableRestaurants || []).map((r: any) => (
            <TouchableOpacity
              key={r.id}
              style={[styles.gatePrimaryBtn, { marginBottom: 8 }]}
              onPress={async () => {
                try {
                  if (switchWorkspace) await switchWorkspace('RESTAURANT_OWNER', r.id);
                } catch (e: any) {
                  showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
                }
              }}
            >
              <Text style={styles.gatePrimaryBtnText}>{translate("portal.ui.manage")}{' '}{r.name}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
            <Text style={styles.gateSecondaryBtnText}>{translate("common.ui.backToHome")}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.gateContainer}>
      <View style={styles.gateCard}>
        <Ionicons name="restaurant-outline" size={54} color={colors.primary} />
        <Text style={styles.gateTitle}>{translate("portal.ui.waitingForRestaurantLink")}</Text>
        <Text style={styles.gateSubtitle}>{translate("portal.ui.yourAccountIsNotLinked")}</Text>
        <TouchableOpacity style={styles.gatePrimaryBtn} onPress={() => router.replace('/auth/register-restaurant')}>
          <Text style={styles.gatePrimaryBtnText}>{translate("portal.ui.registerRestaurant")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.gateSecondaryBtn} onPress={() => router.replace('/')}>
          <Text style={styles.gateSecondaryBtnText}>{translate("common.ui.backToHome")}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};
