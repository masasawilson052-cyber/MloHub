import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { RestaurantServiceOffering } from '../../types/domain';
import {
  SignupDraftState,
  BUSINESS_TYPE_OPTIONS,
  CUISINE_PRESETS,
  SERVICE_OFFERING_OPTIONS,
} from './signupTypes';
import { SignupStyles } from './signupStyles';

interface Props {
  draft: SignupDraftState;
  isSaving: boolean;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onChangeDraft: (patch: Partial<SignupDraftState>) => void;
  onBack: () => void;
  onNext: () => Promise<void>;
  hideFooter?: boolean;
}

export const Step2BusinessDetails: React.FC<Props> = ({
  draft,
  isSaving,
  t,
  colors,
  styles,
  onChangeDraft,
  onBack,
  onNext,
  hideFooter = false,
}) => {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const toggleOffering = (id: RestaurantServiceOffering) => {
    const exists = draft.serviceOfferings.includes(id);
    const next = exists
      ? draft.serviceOfferings.filter((x) => x !== id)
      : [...draft.serviceOfferings, id];
    onChangeDraft({ serviceOfferings: next });
    setErrors((e) => ({ ...e, serviceOfferings: '' }));
  };

  const handleNext = async () => {
    const nextErrs: Record<string, string> = {};
    if (!draft.businessName.trim()) nextErrs.businessName = t('signupErrBusinessName');
    if (!draft.cuisineType.trim()) nextErrs.cuisineType = t('signupErrCuisine');
    if (draft.serviceOfferings.length === 0) nextErrs.serviceOfferings = t('signupErrOfferings');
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
      <Text style={styles.stepTitle}>{t('signupStep2Title')}</Text>
      <Text style={styles.stepSub}>{t('signupStep2Sub')}</Text>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupBusinessNameLabel')}</Text>
        <TextInput
          style={[styles.input, errors.businessName && styles.inputError]}
          value={draft.businessName}
          onChangeText={(v) => {
            onChangeDraft({ businessName: v });
            setErrors((e) => ({ ...e, businessName: '' }));
          }}
          placeholder={t('signupBusinessNamePlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.businessName && <Text style={styles.errorText}>{errors.businessName}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupBusinessTypeLabel')}</Text>
        <View style={styles.chipGrid}>
          {BUSINESS_TYPE_OPTIONS.map((opt) => {
            const active = draft.businessType === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => onChangeDraft({ businessType: opt.id })}
              >
                <Ionicons name={opt.icon as any} size={18} color={colors.primary} />
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{t(opt.labelKey)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupCuisineLabel')}</Text>
        <View style={styles.chipGrid}>
          {CUISINE_PRESETS.map((preset) => {
            const active = draft.cuisineType === preset;
            return (
              <TouchableOpacity
                key={preset}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => {
                  onChangeDraft({ cuisineType: preset });
                  setErrors((e) => ({ ...e, cuisineType: '' }));
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{preset}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={[styles.input, errors.cuisineType && styles.inputError]}
          value={draft.cuisineType}
          onChangeText={(v) => {
            onChangeDraft({ cuisineType: v });
            setErrors((e) => ({ ...e, cuisineType: '' }));
          }}
          placeholder={t('signupCuisinePlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.cuisineType && <Text style={styles.errorText}>{errors.cuisineType}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupOfferingsLabel')}</Text>
        <View style={styles.chipGrid}>
          {SERVICE_OFFERING_OPTIONS.map((opt) => {
            const active = draft.serviceOfferings.includes(opt.id);
            return (
              <TouchableOpacity
                key={opt.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => toggleOffering(opt.id)}
              >
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={active ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{t(opt.labelKey)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {!!errors.serviceOfferings && <Text style={styles.errorText}>{errors.serviceOfferings}</Text>}
      </View>

      {!!errors.form && <Text style={styles.errorText}>{errors.form}</Text>}

      {!hideFooter && (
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
      )}
    </View>
  );
};
