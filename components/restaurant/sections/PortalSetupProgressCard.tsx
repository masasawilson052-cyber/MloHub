import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../theme/radius';
import { RestaurantEntity } from '../../../db/types';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantTab } from '../index';
import { PortalStyles } from './portalStyles';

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
          {language === 'sw' ? 'Hatua za Usanidi wa Mgahawa' : 'Restaurant Setup Progress'}
        </Text>
        <Text style={styles.setupCardStepText}>
          {[true, hasActiveBranch, hasConfiguredHours, hasValidMenuItem, activeRestaurant.isPublished].filter(Boolean).length} / 5{' '}
          {language === 'sw' ? 'zimekamilika' : 'completed'}
        </Text>
      </View>
      <View style={styles.setupChecklist}>
        <View style={styles.setupItem}>
          <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
          <Text style={styles.setupItemTextDone}>
            {language === 'sw' ? 'Ombi la mgahawa limeidhinishwa na msimamizi' : 'Application approved by platform admin'}
          </Text>
        </View>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('settings')}>
          <Ionicons
            name={hasActiveBranch ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasActiveBranch ? '#16a34a' : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasActiveBranch && styles.setupItemTextDone]}>
            {language === 'sw' ? 'Ongeza angalau tawi 1 la biashara' : 'Add at least one operating branch'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('settings')}>
          <Ionicons
            name={hasConfiguredHours ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasConfiguredHours ? '#16a34a' : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasConfiguredHours && styles.setupItemTextDone]}>
            {language === 'sw' ? 'Sanidi masaa ya kazi ya tawi' : 'Configure branch operating hours'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.setupItem} onPress={() => onSelectTab('menu')}>
          <Ionicons
            name={hasValidMenuItem ? 'checkmark-circle' : 'ellipse-outline'}
            size={18}
            color={hasValidMenuItem ? '#16a34a' : colors.textMuted}
          />
          <Text style={[styles.setupItemText, hasValidMenuItem && styles.setupItemTextDone]}>
            {language === 'sw' ? 'Weka angalau chakula 1 chenye bei halali kwenye menyu' : 'Add at least one menu item with valid price'}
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
            color={activeRestaurant.isPublished ? '#16a34a' : colors.textMuted}
          />
          <Text style={[styles.setupItemText, activeRestaurant.isPublished && styles.setupItemTextDone]}>
            {language === 'sw' ? 'Tayari kuzindua / Mgahawa umezinduliwa mtandaoni' : 'Ready to publish / Live online'}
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
          <Text style={{ fontSize: 12, color: colors.textSecondary, flex: 1 }}>
            {!hasActiveBranch
              ? language === 'sw'
                ? 'Hatua inayofuata: Ongeza tawi kwenye Mipangilio (Hatua ya 2).'
                : 'Next step: Add an operating branch in Settings (Step 2).'
              : !hasValidMenuItem
              ? language === 'sw'
                ? 'Hatua inayofuata: Ongeza chakula chenye bei kwenye Menyu (Hatua ya 4).'
                : 'Next step: Add a menu item with a valid price in Menu (Step 4).'
              : language === 'sw'
              ? 'Mgahawa wako uko tayari kuzinduliwa mtandaoni!'
              : 'Your restaurant is ready to go live online!'}
          </Text>
          <TouchableOpacity
            style={[
              styles.publishActionBtn,
              {
                backgroundColor:
                  activeRestaurant.launchStatus === 'GO_LIVE_REVIEW'
                    ? colors.info
                    : isPublishPrerequisitesMet
                    ? '#16a34a'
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
                ? language === 'sw'
                  ? 'Inakaguliwa...'
                  : 'Review Pending...'
                : activeRestaurant.launchStatus === 'CORRECTIONS_REQUIRED'
                ? language === 'sw'
                  ? 'Wasilisha Tena'
                  : 'Resubmit Launch'
                : language === 'sw'
                ? 'Wasilisha Kuzindua'
                : 'Submit for Launch'}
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
            <Ionicons name="radio-button-on" size={16} color="#16a34a" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.success, flex: 1 }}>
              {language === 'sw'
                ? 'Mgahawa wako uko LIVE mtandaoni! Wateja wanaweza kuona menyu na kuagiza sasa.'
                : 'Your restaurant is LIVE online! Customers can now discover your menu and place orders.'}
            </Text>
          </View>
          <TouchableOpacity
            style={{ backgroundColor: '#16a34a', paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radii.md }}
            onPress={onOpenStorefront}
          >
            <Text style={{ color: colors.onPrimary, fontSize: 11.5, fontWeight: '700' }}>
              {language === 'sw' ? 'Tazama Ukurasa wa Wateja →' : 'View Customer Storefront →'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};
