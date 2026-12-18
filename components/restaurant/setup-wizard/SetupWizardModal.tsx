import { Typography } from '../../../theme/typography';
import React, { useState, useMemo, useEffect } from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { useTheme } from '../../../context/ThemeContext';
import { RestaurantEntity } from '../../../types/entities';
import { MenuItem, RestaurantLaunchReadiness } from '../../../types/domain';
import { Step1BrandingPhotos } from './Step1BrandingPhotos';
import { Step2OpeningHours } from './Step2OpeningHours';
import { Step3FastMenu } from './Step3FastMenu';
import { Step4DeliverySettings } from './Step4DeliverySettings';
import { Step5PayoutSetup } from './Step5PayoutSetup';
import { Step6PreviewAndSubmit } from './Step6PreviewAndSubmit';
import { translate } from '../../../i18n/translate';

export type WizardStepKey = 'menu' | 'hours_delivery' | 'payout' | 'preview';

const WIZARD_STEPS: { key: WizardStepKey; labelKey: string }[] = [
  { key: 'menu', labelKey: 'portal.setupWizard.stepMenu' },
  { key: 'hours_delivery', labelKey: 'portal.setupWizard.stepHoursDelivery' },
  { key: 'payout', labelKey: 'portal.setupWizard.stepPayout' },
  { key: 'preview', labelKey: 'portal.setupWizard.stepPreview' },
];

interface Props {
  visible: boolean;
  restaurant: RestaurantEntity;
  branchId: string | null;
  menuItems: MenuItem[];
  readiness: RestaurantLaunchReadiness | null;
  language: 'en' | 'sw';
  onSaveProfile: (updates: Partial<RestaurantEntity>) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onSubmitToGoLive: () => Promise<void>;
  onClose: () => void;
}

function firstMissingStep(r: RestaurantLaunchReadiness | null): WizardStepKey {
  if (!r) return 'menu';
  if (!r.criteria?.hasValidMenuItem || !r.criteria?.hasCoverImage || !r.criteria?.hasLogo) return 'menu';
  if (!r.criteria?.hasOperatingHours || !r.deliveryConfigured) return 'hours_delivery';
  if (!r.criteria?.hasPayoutConfigured) return 'payout';
  return 'preview';
}

export const SetupWizardModal: React.FC<Props> = ({
  visible,
  restaurant,
  branchId,
  menuItems,
  readiness,
  language,
  onSaveProfile,
  onRefreshAll,
  onSubmitToGoLive,
  onClose,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [activeStep, setActiveStep] = useState<WizardStepKey>(() => firstMissingStep(readiness));

  useEffect(() => {
    if (visible) {
      setActiveStep(firstMissingStep(readiness));
    }
  }, [visible]);

  const pct = Math.max(0, Math.min(100, readiness?.readinessPercent ?? 0));

  const isStepDone = useMemo<Record<WizardStepKey, boolean>>(
    () => ({
      menu: Boolean(readiness?.criteria?.hasValidMenuItem && readiness?.criteria?.hasCoverImage && readiness?.criteria?.hasLogo),
      hours_delivery: Boolean(readiness?.criteria?.hasOperatingHours && readiness?.deliveryConfigured),
      payout: Boolean(readiness?.criteria?.hasPayoutConfigured),
      preview: Boolean(readiness?.canSubmitForReview && pct >= 100),
    }),
    [readiness, pct]
  );

  const advanceStep = () => {
    const idx = WIZARD_STEPS.findIndex((s) => s.key === activeStep);
    if (idx >= 0 && idx < WIZARD_STEPS.length - 1) {
      setActiveStep(WIZARD_STEPS[idx + 1].key);
    }
  };

  const handleSavedAndAdvance = async () => {
    await onRefreshAll();
    advanceStep();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.58)', justifyContent: 'center', padding: 12 }}>
        <View
          style={{
            flex: 1,
            maxHeight: '94%',
            maxWidth: 660,
            width: '100%',
            alignSelf: 'center',
            backgroundColor: colors.appBackground,
            borderRadius: Radii.lg,
            overflow: 'hidden',
          }}
        >
          {/* Header & Readiness Progress Bar */}
          <View style={{ backgroundColor: colors.card, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                  {translate("restaurant.setupWizard.openYourStore", isSw ? 'sw' : 'en')}
                </Text>
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                  {restaurant.name} • {pct}% {translate("restaurant.setupWizard.ready", isSw ? 'sw' : 'en')}
                </Text>
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted, marginTop: 2 }}>
                  {translate("portal.setupWizard.timeEstimate", isSw ? 'sw' : 'en')}
                </Text>
              </View>
              <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={{ padding: 6 }}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={{ height: 8, backgroundColor: colors.surfaceInteractive, borderRadius: 999, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${pct}%`, backgroundColor: pct >= 100 ? colors.success : colors.primary }} />
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {WIZARD_STEPS.map((s) => {
                const active = activeStep === s.key;
                const done = isStepDone[s.key];
                return (
                  <TouchableOpacity
                    key={s.key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: Radii.full,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : done ? colors.success : colors.border,
                      backgroundColor: active ? colors.primarySoft : done ? colors.successSoft : colors.surface,
                    }}
                    onPress={() => setActiveStep(s.key)}
                  >
                    {done && <Ionicons name="checkmark-circle" size={13} color={colors.success} />}
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: active ? colors.primary : done ? colors.success : colors.textSecondary }}>
                      {translate(s.labelKey, isSw ? 'sw' : 'en')}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
            {activeStep === 'menu' && (
              <>
                <Step3FastMenu
                  restaurantId={restaurant.id}
                  branchId={branchId}
                  cuisine={restaurant.cuisine}
                  existingMenuCount={readiness?.menuItemCount ?? menuItems.length}
                  menuPhotoPercent={readiness?.menuPhotoPercent ?? 0}
                  language={language}
                  colors={colors}
                  onSaved={handleSavedAndAdvance}
                  onSkip={advanceStep}
                />
                <Step1BrandingPhotos
                  restaurant={restaurant}
                  language={language}
                  colors={colors}
                  onSaveProfile={onSaveProfile}
                  onComplete={handleSavedAndAdvance}
                  onSkip={advanceStep}
                />
              </>
            )}
            {activeStep === 'hours_delivery' && (
              <>
                <Step2OpeningHours
                  branchId={branchId}
                  language={language}
                  colors={colors}
                  onSaved={onRefreshAll}
                  onSkip={advanceStep}
                />
                <Step4DeliverySettings
                  branchId={branchId}
                  language={language}
                  colors={colors}
                  onSaved={handleSavedAndAdvance}
                  onSkip={advanceStep}
                />
              </>
            )}
            {activeStep === 'payout' && (
              <Step5PayoutSetup
                restaurantId={restaurant.id}
                restaurantName={restaurant.name}
                ownerName={restaurant.ownerName}
                language={language}
                colors={colors}
                onSaved={handleSavedAndAdvance}
                onSkip={advanceStep}
              />
            )}
            {activeStep === 'preview' && (
              <Step6PreviewAndSubmit
                restaurant={restaurant}
                menuItems={menuItems}
                readiness={readiness}
                language={language}
                colors={colors}
                onSubmitToGoLive={async () => {
                  await onSubmitToGoLive();
                  onClose();
                }}
                onJumpToStep={(k) => {
                  if (k === 'photos' || k === 'menu') setActiveStep('menu');
                  else if (k === 'hours' || k === 'delivery') setActiveStep('hours_delivery');
                  else setActiveStep('payout');
                }}
              />
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
