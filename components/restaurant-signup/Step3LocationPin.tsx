import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { BranchLocationPickerModal } from '../restaurant/BranchLocationPickerModal';
import { DAR_ES_SALAAM_LOCATION_PRESETS } from '../../constants/branchPresets';
import { SignupDraftState } from './signupTypes';
import { SignupStyles } from './signupStyles';

interface Props {
  draft: SignupDraftState;
  isSaving: boolean;
  language: 'en' | 'sw';
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onChangeDraft: (patch: Partial<SignupDraftState>) => void;
  onBack: () => void;
  onNext: () => Promise<void>;
}

export const Step3LocationPin: React.FC<Props> = ({
  draft,
  isSaving,
  language,
  t,
  colors,
  styles,
  onChangeDraft,
  onBack,
  onNext,
}) => {
  const [pickerVisible, setPickerVisible] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const hasPin = typeof draft.latitude === 'number' && typeof draft.longitude === 'number';

  const handleNext = async () => {
    const nextErrs: Record<string, string> = {};
    if (!hasPin) nextErrs.pin = t('signupErrPinRequired');
    if (!draft.landmark.trim()) nextErrs.landmark = t('signupErrLandmarkRequired');
    setErrors(nextErrs);
    if (Object.keys(nextErrs).length > 0) return;

    try {
      await onNext();
    } catch (err: any) {
      setErrors({ form: err?.message || t('portalErrorTitle') });
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.stepTitle}>{t('signupStep3Title')}</Text>
      <Text style={styles.stepSub}>{t('signupStep3Sub')}</Text>

      <View style={styles.fieldGroup}>
        {hasPin ? (
          <View style={styles.verifiedPill}>
            <Ionicons name="location" size={16} color={colors.success} />
            <Text style={styles.verifiedPillText}>
              {t('signupPinSetBadge')} ({draft.latitude?.toFixed(4)}, {draft.longitude?.toFixed(4)})
            </Text>
          </View>
        ) : (
          <Text style={styles.helperText}>{t('signupPinMissingNotice')}</Text>
        )}

        <TouchableOpacity
          style={[styles.primaryBtn, errors.pin && { borderWidth: 1.5, borderColor: colors.danger }]}
          onPress={() => setPickerVisible(true)}
        >
          <Ionicons name="map-outline" size={18} color={colors.onPrimary} />
          <Text style={styles.primaryBtnText}>
            {hasPin ? t('signupPinChangeBtn') : t('signupPinRequiredBtn')}
          </Text>
        </TouchableOpacity>
        {!!errors.pin && <Text style={styles.errorText}>{errors.pin}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.helperText}>{t('signupQuickAreaLabel')}</Text>
        <View style={styles.chipGrid}>
          {DAR_ES_SALAAM_LOCATION_PRESETS.slice(0, 8).map((preset) => {
            const active = draft.ward === preset.ward && hasPin;
            return (
              <TouchableOpacity
                key={preset.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => {
                  onChangeDraft({
                    latitude: preset.latitude,
                    longitude: preset.longitude,
                    region: preset.region,
                    district: preset.district,
                    ward: preset.ward,
                    neighborhood: preset.ward,
                    address: draft.address || preset.address,
                  });
                  setErrors((e) => ({ ...e, pin: '' }));
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{preset.ward}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupNeighborhoodLabel')}</Text>
        <TextInput
          style={styles.input}
          value={draft.neighborhood}
          onChangeText={(v) => onChangeDraft({ neighborhood: v })}
          placeholder={t('signupNeighborhoodPlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupLandmarkLabel')}</Text>
        <TextInput
          style={[styles.input, errors.landmark && styles.inputError]}
          value={draft.landmark}
          onChangeText={(v) => {
            onChangeDraft({ landmark: v, address: draft.address || v });
            setErrors((e) => ({ ...e, landmark: '' }));
          }}
          placeholder={t('signupLandmarkPlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.landmark && <Text style={styles.errorText}>{errors.landmark}</Text>}
      </View>

      {!!errors.form && <Text style={styles.errorText}>{errors.form}</Text>}

      <View style={styles.footerRow}>
        <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={onBack} disabled={isSaving}>
          <Text style={styles.secondaryBtnText}>{t('signupBack')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryBtn, { flex: 1.5 }, isSaving && { opacity: 0.7 }]}
          onPress={handleNext}
          disabled={isSaving}
        >
          {isSaving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.primaryBtnText}>{t('signupNext')}</Text>
          )}
        </TouchableOpacity>
      </View>

      <BranchLocationPickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        initialCoordinates={
          hasPin ? { latitude: draft.latitude!, longitude: draft.longitude! } : undefined
        }
        language={language}
        onSelectLocation={(loc) => {
          onChangeDraft({
            latitude: loc.latitude,
            longitude: loc.longitude,
            region: loc.region,
            district: loc.district,
            ward: loc.ward,
            neighborhood: loc.ward || loc.district,
            address: loc.address,
          });
          setErrors((e) => ({ ...e, pin: '' }));
        }}
      />
    </View>
  );
};
