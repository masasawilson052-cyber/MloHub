import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantEntity } from '../../../db/types';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { PortalStyles } from './portalStyles';

interface Props {
  activeRestaurant: RestaurantEntity;
  isPublishPrerequisitesMet: boolean;
  launchReadiness: RestaurantLaunchReadiness | null;
  launchReadinessLoading: boolean;
  onPublishRestaurant: () => void;
  onOpenSetupWizard?: () => void;
  language: string;
  colors: ThemeColors;
  styles: PortalStyles;
}

export const PortalLaunchBanner: React.FC<Props> = ({
  activeRestaurant,
  isPublishPrerequisitesMet,
  launchReadiness,
  launchReadinessLoading,
  onPublishRestaurant,
  onOpenSetupWizard,
  language,
  colors,
  styles,
}) => {
  if (activeRestaurant.isPublished) return null;

  return (
    <View style={styles.publishBanner}>
      <View style={styles.publishBannerContent}>
        <Ionicons
          name={
            activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
              ? 'time'
              : isPublishPrerequisitesMet
              ? 'checkmark-circle'
              : 'alert-circle'
          }
          size={24}
          color={
            activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
              ? colors.info
              : isPublishPrerequisitesMet
              ? colors.success
              : colors.warning
          }
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.publishBannerTitle}>
            {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
              ? language === 'sw'
                ? 'Uhakiki wa Kuzindua Unaendelea (Gate B)'
                : 'Launch Review Pending Admin Approval'
              : activeRestaurant.launchStatus === 'CORRECTIONS_REQUIRED'
              ? language === 'sw'
                ? 'Marekebisho Yanahitajika Kabla ya Kuzindua'
                : 'Corrections Required Before Launch'
              : isPublishPrerequisitesMet
              ? language === 'sw'
                ? 'Mgahawa Uko Tayari Kuzindua! 🎉'
                : 'Store Ready to Launch! 🎉'
              : language === 'sw'
              ? 'Usajili Haujakamilika / Mgahawa Haujazinduliwa'
              : 'Setup Incomplete / Unpublished'}
          </Text>
          {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW' ? (
            <Text style={styles.publishBannerSub}>
              {language === 'sw'
                ? 'Ombi lako la kuzindua mgahawa linakaguliwa na wasimamizi. Wateja hawataona mgahawa mpaka utakapoidhinishwa rasmi.'
                : 'Your store launch request is currently under Gate B administrative review. Customers will not see your store until launch approval is granted.'}
            </Text>
          ) : isPublishPrerequisitesMet ? (
            <Text style={styles.publishBannerSub}>
              {language === 'sw'
                ? 'Hongera! Umekamilisha usanidi wote wa msingi. Bonyeza "Wasilisha Kuzindua" hapa chini ili kuomba idhini ya Msimamizi Mkuu (Gate B).'
                : 'Congratulations! All essential setup prerequisites are complete. Tap "Submit for Launch" below to send your store launch review to platform administrators (Gate B).'}
            </Text>
          ) : launchReadiness ? (
            <View style={{ marginTop: 8, gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.textPrimary }}>
                STORE LAUNCH READINESS ({launchReadiness.readinessPercent}%)
              </Text>
              <View style={{ gap: 3, marginTop: 2 }}>
                {[
                  { label: 'Business documents', met: launchReadiness.criteria?.hasVerificationDoc },
                  { label: 'Active branch', met: launchReadiness.criteria?.hasActiveBranch },
                  { label: 'Exact location', met: launchReadiness.criteria?.hasAddress },
                  { label: 'Opening hours', met: launchReadiness.criteria?.hasOperatingHours },
                  { label: 'Storefront image', met: launchReadiness.criteria?.hasGalleryPhotos },
                  { label: 'Verified owner phone', met: launchReadiness.criteria?.hasPhone },
                  { label: 'Menu', met: launchReadiness.criteria?.hasValidMenuItem && launchReadiness.criteria?.hasPricedItem },
                  { label: 'Payout destination', met: launchReadiness.criteria?.hasPayoutConfigured },
                  { label: 'Delivery configuration', met: launchReadiness.criteria?.hasAddress },
                ].map((item, idx) => (
                  <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>{item.label}</Text>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: item.met ? colors.success : colors.danger }}>
                      {item.met ? '✓' : '✕'}
                    </Text>
                  </View>
                ))}
              </View>

              {launchReadiness.blockers && launchReadiness.blockers.length > 0 && (
                <View style={{ marginTop: 4, gap: 2 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.danger }}>
                    {language === 'sw' ? 'Mambo yanayozuia uzinduzi:' : 'Items blocking launch:'}
                  </Text>
                  {launchReadiness.blockers.map((b, idx) => (
                    <Text key={idx} style={{ fontSize: 10.5, color: colors.danger }}>
                      • {b}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          ) : (
            <Text style={styles.publishBannerSub}>
              {launchReadinessLoading
                ? 'Evaluating store launch readiness...'
                : language === 'sw'
                ? 'Inakagua vigezo vya uzinduzi wa duka...'
                : 'Checking store launch readiness criteria...'}
            </Text>
          )}
        </View>
        {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW' ? (
          <View style={[styles.publishActionBtn, { backgroundColor: colors.infoSoft, borderColor: colors.info, borderWidth: 1 }]}>
            <Text style={[styles.publishActionBtnText, { color: colors.info }]}>
              {language === 'sw' ? 'Inakaguliwa...' : 'In Review...'}
            </Text>
          </View>
        ) : (
          <View style={{ gap: 6, alignItems: 'flex-end' }}>
            {onOpenSetupWizard && (
              <TouchableOpacity
                style={[styles.publishActionBtn, { backgroundColor: colors.primary }]}
                onPress={onOpenSetupWizard}
                activeOpacity={0.85}
              >
                <Text style={styles.publishActionBtnText}>
                  {language === 'sw' ? 'Fungua duka lako' : 'Open Setup Wizard'}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[
                styles.publishActionBtn,
                isPublishPrerequisitesMet && { backgroundColor: colors.success },
                !isPublishPrerequisitesMet && { opacity: 0.5, backgroundColor: colors.textMuted },
              ]}
              onPress={onPublishRestaurant}
              disabled={!isPublishPrerequisitesMet}
              activeOpacity={0.85}
            >
              <Text style={styles.publishActionBtnText}>
                {activeRestaurant.launchStatus === 'CORRECTIONS_REQUIRED'
                  ? language === 'sw'
                    ? 'Wasilisha Tena'
                    : 'Resubmit Launch'
                  : language === 'sw'
                  ? 'Wasilisha Kuzindua'
                  : 'Submit for Launch'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
};
