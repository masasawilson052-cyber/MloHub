import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantEntity } from '../../../types/entities';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { PortalStyles } from './portalStyles';
import { translate } from '../../../i18n/translate';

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
              ? translate("restaurant.portalLaunchBanner.launchReviewPendingAdmin", language)
              : activeRestaurant.launchStatus === 'CORRECTIONS_REQUIRED'
              ? translate("restaurant.portalLaunchBanner.correctionsRequiredBeforeLaunch", language)
              : isPublishPrerequisitesMet
              ? translate("restaurant.portalLaunchBanner.storeReadyToLaunch", language)
              : translate("restaurant.portalLaunchBanner.setupIncompleteUnpublished", language)}
          </Text>
          {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW' ? (
            <Text style={styles.publishBannerSub}>
              {translate("restaurant.portalLaunchBanner.yourStoreLaunchRequest", language)}
            </Text>
          ) : isPublishPrerequisitesMet ? (
            <Text style={styles.publishBannerSub}>
              {translate("restaurant.portalLaunchBanner.congratulationsAllEssentialSetup", language)}
            </Text>
          ) : launchReadiness ? (
            <View style={{ marginTop: 8, gap: 4 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textPrimary }}>{translate("portal.ui.storeLaunchReadiness")}{launchReadiness.readinessPercent}%)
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
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>{item.label}</Text>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: item.met ? colors.success : colors.danger }}>
                      {item.met ? '' : ''}
                    </Text>
                  </View>
                ))}
              </View>

              {launchReadiness.blockers && launchReadiness.blockers.length > 0 && (
                <View style={{ marginTop: 4, gap: 2 }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.danger }}>
                    {translate("restaurant.portalLaunchBanner.itemsBlockingLaunch", language)}
                  </Text>
                  {launchReadiness.blockers.map((b, idx) => (
                    <Text key={idx} style={{ fontSize: Typography.caption.fontSize, color: colors.danger }}>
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
                : translate("restaurant.portalLaunchBanner.checkingStoreLaunchReadiness", language)}
            </Text>
          )}
        </View>
        {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW' ? (
          <View style={[styles.publishActionBtn, { backgroundColor: colors.infoSoft, borderColor: colors.info, borderWidth: 1 }]}>
            <Text style={[styles.publishActionBtnText, { color: colors.info }]}>
              {translate("restaurant.portalLaunchBanner.inReview", language)}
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
                  {translate("restaurant.portalLaunchBanner.openSetupWizard", language)}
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
                  ? translate("restaurant.portalLaunchBanner.resubmitLaunch", language)
                  : translate("restaurant.portalLaunchBanner.submitForLaunch", language)}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
};
