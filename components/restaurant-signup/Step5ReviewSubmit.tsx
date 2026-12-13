import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import {
  SignupDraftState,
  SignupDocMap,
  StoreEvidenceSlotMap,
  SignupStep,
  REQUIRED_SIGNUP_DOCS,
  BUSINESS_TYPE_OPTIONS,
  SERVICE_OFFERING_OPTIONS,
} from './signupTypes';
import { SignupStyles } from './signupStyles';
import { translate } from '../../i18n/translate';

interface Props {
  draft: SignupDraftState;
  docs: SignupDocMap;
  evidence: StoreEvidenceSlotMap;
  isSubmitting: boolean;
  language?: 'en' | 'sw';
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onJumpToStep: (step: SignupStep) => void;
  onBack: () => void;
  onSubmit: () => Promise<void>;
}

export const Step5ReviewSubmit: React.FC<Props> = ({
  draft,
  docs,
  evidence,
  isSubmitting,
  language = 'sw',
  t,
  colors,
  styles,
  onJumpToStep,
  onBack,
  onSubmit,
}) => {
  const [submitError, setSubmitError] = useState('');

  const uploadedCount = REQUIRED_SIGNUP_DOCS.filter((d) => docs[d.type]?.state === 'UPLOADED').length;
  const storePhotoCount =
    (evidence.STOREFRONT?.state === 'UPLOADED' ? 1 : 0) +
    (evidence.KITCHEN?.state === 'UPLOADED' ? 1 : 0);
  const hasVideo = evidence.VIDEO?.state === 'UPLOADED';
  const typeOpt = BUSINESS_TYPE_OPTIONS.find((b) => b.id === draft.businessType);
  const offeringsLabel = draft.serviceOfferings
    .map((id) => {
      const opt = SERVICE_OFFERING_OPTIONS.find((o) => o.id === id);
      return opt ? t(opt.labelKey) : id;
    })
    .join(' • ');

  const handleSubmit = async () => {
    setSubmitError('');
    try {
      await onSubmit();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('PHONE_NOT_VERIFIED')) {
        setSubmitError(t('signupErrPhoneVerifyFirst'));
      } else {
        setSubmitError(msg || t('portalErrorTitle'));
      }
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.stepTitle}>{t('signupStep5Title')}</Text>
      <Text style={styles.stepSub}>{t('signupStep5Sub')}</Text>

      <View style={styles.reviewRow}>
        <View style={styles.reviewHeader}>
          <Text style={styles.reviewLabel}>{t('signupReviewOwner')}</Text>
          <TouchableOpacity onPress={() => onJumpToStep(1)}>
            <Text style={styles.editLink}>{t('signupEdit')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.reviewValue}>{draft.ownerName}</Text>
        <Text style={styles.helperText}>
          {draft.ownerPhone} {draft.ownerEmail ? `• ${draft.ownerEmail}` : ''}
        </Text>
        {!draft.phoneVerifiedAt && (
          <View style={[styles.warningBox, { marginTop: 6 }]}>
            <Text style={styles.warningText}>{translate('signup.p36.phoneNotVerifiedBadge', language)}</Text>
          </View>
        )}
      </View>

      <View style={styles.reviewRow}>
        <View style={styles.reviewHeader}>
          <Text style={styles.reviewLabel}>{t('signupReviewBusiness')}</Text>
          <TouchableOpacity onPress={() => onJumpToStep(2)}>
            <Text style={styles.editLink}>{t('signupEdit')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.reviewValue}>{draft.businessName}</Text>
        <Text style={styles.helperText}>
          {typeOpt ? t(typeOpt.labelKey) : draft.businessType} • {draft.cuisineType}
        </Text>
        <Text style={styles.helperText}>{offeringsLabel}</Text>
      </View>

      <View style={styles.reviewRow}>
        <View style={styles.reviewHeader}>
          <Text style={styles.reviewLabel}>{t('signupReviewLocation')}</Text>
          <TouchableOpacity onPress={() => onJumpToStep(2)}>
            <Text style={styles.editLink}>{t('signupEdit')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.reviewValue}>{draft.landmark || draft.address}</Text>
        <Text style={styles.helperText}>
          {draft.neighborhood || draft.ward || draft.district || draft.region}
          {draft.latitude != null && draft.longitude != null
            ? ` (${draft.latitude.toFixed(4)}, ${draft.longitude.toFixed(4)})`
            : ''}
        </Text>
      </View>

      <View style={styles.reviewRow}>
        <View style={styles.reviewHeader}>
          <Text style={styles.reviewLabel}>{t('signupReviewDocs')}</Text>
          <TouchableOpacity onPress={() => onJumpToStep(3)}>
            <Text style={styles.editLink}>{t('signupEdit')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.reviewValue}>
          {uploadedCount} {t('signupReviewDocsCount')}
        </Text>
        {uploadedCount < 3 && (
          <View style={[styles.warningBox, { marginTop: 6 }]}>
            <Text style={styles.warningText}>{t('signupReviewDocsLaterNote')}</Text>
          </View>
        )}
      </View>

      <View style={[styles.reviewRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
        <View style={styles.reviewHeader}>
          <Text style={styles.reviewLabel}>{t('signupReviewStoreEvidence')}</Text>
          <TouchableOpacity onPress={() => onJumpToStep(3)}>
            <Text style={styles.editLink}>{t('signupEdit')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.reviewValue}>
          {storePhotoCount} {t('signupReviewStoreEvidenceCount')}
        </Text>
        <Text style={styles.helperText}>
          {hasVideo ? ` ${t('signupReviewVideoIncluded')}` : t('signupReviewVideoLater')}
        </Text>
      </View>

      {!!submitError && <Text style={styles.errorText}>{submitError}</Text>}

      <View style={styles.footerRow}>
        <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={onBack} disabled={isSubmitting}>
          <Text style={styles.secondaryBtnText}>{t('signupBack')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryBtn, { flex: 1.6 }, isSubmitting && { opacity: 0.7 }]}
          onPress={handleSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Ionicons name="paper-plane-outline" size={18} color={colors.onPrimary} />
              <Text style={styles.primaryBtnText}>{t('signupSubmit')}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
