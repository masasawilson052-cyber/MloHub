import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../theme/radius';
import { RestaurantEntity } from '../../../types/entities';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantTab } from '../index';
import { PortalStyles } from './portalStyles';
import { translate } from '../../../i18n/translate';

interface Props {
  activeRestaurant: RestaurantEntity;
  isAllSetupCompleted: boolean;
  hasActiveBranch: boolean;
  hasConfiguredHours: boolean;
  hasValidMenuItem: boolean;
  isPublishPrerequisitesMet: boolean;
  onSelectTab: (tab: RestaurantTab) => void;
  onPublishRestaurant: () => void;
  onOpenStorefront: () => void;
  language: string;
  colors: ThemeColors;
  styles: PortalStyles;
}

export const PortalSetupProgressCard: React.FC<Props> = ({
  activeRestaurant,
  isAllSetupCompleted,
  hasActiveBranch,
  hasConfiguredHours,
  hasValidMenuItem,
  isPublishPrerequisitesMet,
  onSelectTab,
  onPublishRestaurant,
  onOpenStorefront,
  language,
  colors,
  styles,
}) => {
  if (isAllSetupCompleted) return null;

  return (
    <View style={styles.setupCard}>
      <View style={styles.setupCardHeader}>
        <Text style={styles.setupCardTitle}>
          {translate("restaurant.portalSetupProgress.restaurantSetupProgress", language)}
        </Text>
        <Text style={styles.setupCardStepText}>
          {[true, hasActiveBranch, hasConfiguredHours, hasValidMenuItem, activeRestaurant.isPublished].filter(Boolean).length} / 5{' '}
          {translate("restaurant.portalSetupProgress.completed", language)}
        </Text>
      </View>
      <View style={styles.setupChecklist}>
        <View style={styles.setupItem}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.setupItemTextDone}>
            {translate("restaurant.portalSetupProgress.applicationApprovedByPlatform", language)}
          </Text>
        </View>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('settings')}>
          <Ionicons
            name={hasActiveBranch ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasActiveBranch ? colors.success : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasActiveBranch && styles.setupItemTextDone]}>
            {translate("restaurant.portalSetupProgress.addAtLeastOne", language)}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('settings')}>
          <Ionicons
            name={hasConfiguredHours ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasConfiguredHours ? colors.success : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasConfiguredHours && styles.setupItemTextDone]}>
            {translate("restaurant.portalSetupProgress.configureBranchOperatingHours", language)}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('menu')}>
          <Ionicons
            name={hasValidMenuItem ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasValidMenuItem ? colors.success : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasValidMenuItem && styles.setupItemTextDone]}>
            {translate("restaurant.portalSetupProgress.addAtLeastOne2", language)}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.setupItem}
          onPress={() => {
            if (!activeRestaurant.isPublished) onPublishRestaurant();
          }}
          activeOpacity={activeRestaurant.isPublished ? 1 : 0.75}
        >
          <Ionicons
            name={activeRestaurant.isPublished ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={activeRestaurant.isPublished ? colors.success : colors.textMuted}
          />
          <Text style={[styles.setupItemText, activeRestaurant.isPublished && styles.setupItemTextDone]}>
            {translate("restaurant.portalSetupProgress.readyToPublishLive", language)}
          </Text>
        </TouchableOpacity>
      </View>

      {!activeRestaurant.isPublished ? (
        <View
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: colors.divider,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, flex: 1 }}>
            {!hasActiveBranch
              ? translate("restaurant.portalSetupProgress.nextStepAddAn", language)
              : !hasValidMenuItem
              ? translate("restaurant.portalSetupProgress.nextStepAddA", language)
              : translate("restaurant.portalSetupProgress.yourRestaurantIsReady", language)}
          </Text>
          <TouchableOpacity
            style={[
              styles.publishActionBtn,
              {
                backgroundColor:
                  activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
                    ? colors.info
                    : isPublishPrerequisitesMet
                    ? colors.success
                    : colors.textMuted,
              },
              (!isPublishPrerequisitesMet || activeRestaurant.launchStatus === 'GO_LIVE_REVIEW') && { opacity: 0.7 },
            ]}
            onPress={onPublishRestaurant}
            disabled={!isPublishPrerequisitesMet || activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'}
            activeOpacity={0.85}
          >
            <Text style={styles.publishActionBtnText}>
              {activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
                ? translate("restaurant.portalSetupProgress.reviewPending", language)
                : activeRestaurant.launchStatus === 'CORRECTIONS_REQUIRED'
                ? translate("restaurant.portalLaunchBanner.resubmitLaunch", language)
                : translate("restaurant.portalLaunchBanner.submitForLaunch", language)}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: colors.success,
            backgroundColor: colors.successSoft,
            paddingHorizontal: 12,
            paddingBottom: 10,
            borderRadius: Radii.md,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Ionicons name="radio-button-on" size={16} color={colors.success} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.success, flex: 1 }}>
              {translate("restaurant.portalSetupProgress.yourRestaurantIsLive", language)}
            </Text>
          </View>
          <TouchableOpacity
            style={{ backgroundColor: colors.success, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radii.md }}
            onPress={onOpenStorefront}
          >
            <Text style={{ color: colors.onPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>
              {translate("restaurant.portalSetupProgress.viewCustomerStorefront", language)}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};
