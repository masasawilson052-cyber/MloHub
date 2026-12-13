import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import {
  pickVerificationDocument,
  uploadVerificationDocument,
  recordVerificationDocument,
} from '../../services/MerchantVerificationService';
import {
  SignupDraftState,
  SignupDocMap,
  RequiredDocType,
  REQUIRED_SIGNUP_DOCS,
  DocumentRequirementMap,
} from './signupTypes';
import { SignupStyles } from './signupStyles';
import { translate } from '../../i18n/translate';

interface Props {
  draft: SignupDraftState;
  userId: string;
  docs: SignupDocMap;
  docRequirements?: DocumentRequirementMap;
  language?: 'en' | 'sw';
  isSaving: boolean;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onUpdateDocSlot: (docType: RequiredDocType, patch: SignupDocMap[RequiredDocType]) => void;
  onChangeDraft: (patch: Partial<SignupDraftState>) => void;
  onBack: () => void;
  onNext: () => Promise<void>;
  hideFooter?: boolean;
}

export const Step4DocumentsUpload: React.FC<Props> = ({
  draft,
  userId,
  docs,
  docRequirements,
  language = 'sw',
  isSaving,
  t,
  colors,
  styles,
  onUpdateDocSlot,
  onChangeDraft,
  onBack,
  onNext,
  hideFooter = false,
}) => {
  const [lastPicked, setLastPicked] = useState<
    Partial<Record<RequiredDocType, { uri: string; mimeType: string; fileName?: string }>>
  >({});
  const [formError, setFormError] = useState('');

  const uploadFile = async (
    docType: RequiredDocType,
    picked: { uri: string; mimeType: string; fileName?: string }
  ) => {
    if (!draft.applicationId || !userId) {
      onUpdateDocSlot(docType, { state: 'FAILED', error: t('signupErrPhoneVerifyFirst') });
      return;
    }

    onUpdateDocSlot(docType, { state: 'UPLOADING', fileName: picked.fileName, error: undefined });
    try {
      const uploaded = await uploadVerificationDocument({
        userId,
        applicationId: draft.applicationId,
        documentType: docType,
        uri: picked.uri,
        mimeType: picked.mimeType,
      });
      const saved = await recordVerificationDocument({
        applicationId: draft.applicationId,
        ownerUserId: userId,
        documentType: docType,
        storagePath: uploaded.path,
      });
      onUpdateDocSlot(docType, {
        state: 'UPLOADED',
        doc: saved,
        fileName: picked.fileName,
        error: undefined,
      });
    } catch (err: any) {
      onUpdateDocSlot(docType, {
        state: 'FAILED',
        fileName: picked.fileName,
        error: err?.message || t('portalDocUploadFailed'),
      });
    }
  };

  const handlePickAndUpload = async (docType: RequiredDocType) => {
    try {
      const picked = await pickVerificationDocument();
      if (!picked) return;
      setLastPicked((prev) => ({ ...prev, [docType]: picked }));
      await uploadFile(docType, picked);
    } catch (err: any) {
      onUpdateDocSlot(docType, {
        state: 'FAILED',
        error: err?.message || t('portalDocUploadFailed'),
      });
    }
  };

  const handleRetry = async (docType: RequiredDocType) => {
    const cached = lastPicked[docType];
    if (cached) {
      await uploadFile(docType, cached);
    } else {
      await handlePickAndUpload(docType);
    }
  };

  const uploadedCount = REQUIRED_SIGNUP_DOCS.filter((d) => docs[d.type]?.state === 'UPLOADED').length;
  const anyUploading = REQUIRED_SIGNUP_DOCS.some((d) => docs[d.type]?.state === 'UPLOADING');

  const handleNext = async () => {
    setFormError('');
    try {
      await onNext();
    } catch (err: any) {
      setFormError(err?.message || t('portalErrorTitle'));
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.stepTitle}>{t('signupStep4Title')}</Text>
      <Text style={styles.stepSub}>{t('signupStep4Sub')}</Text>

      {REQUIRED_SIGNUP_DOCS.map((spec) => {
        const slot = docs[spec.type];
        const statusColor =
          slot.state === 'UPLOADED'
            ? colors.success
            : slot.state === 'FAILED'
            ? colors.danger
            : slot.state === 'UPLOADING'
            ? colors.primary
            : colors.textMuted;
        const statusLabel =
          slot.state === 'UPLOADED'
            ? t('signupDocStatusUploaded')
            : slot.state === 'FAILED'
            ? t('signupDocStatusFailed')
            : slot.state === 'UPLOADING'
            ? t('signupDocStatusUploading')
            : t('signupDocStatusIdle');

        return (
          <View
            key={spec.type}
            style={[
              styles.docCard,
              slot.state === 'UPLOADED' && { borderColor: colors.success },
              slot.state === 'FAILED' && { borderColor: colors.danger },
            ]}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ionicons name={spec.icon} size={20} color={colors.primary} />
                <Text style={styles.label}>{t(spec.titleKey)}</Text>
              </View>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: statusColor }}>{statusLabel}</Text>
            </View>

            <Text style={styles.helperText}>{t(spec.whereKey)}</Text>
            <Text style={[styles.helperText, { color: colors.primary, fontWeight: '700' }]}>
              {(() => {
                const req = docRequirements?.[spec.type] || 'GO_LIVE';
                if (req === 'SUBMIT') return translate('signup.p36.reqSubmit', language);
                if (req === 'FIRST_PAYOUT') return translate('signup.p36.reqFirstPayout', language);
                if (req === 'OPTIONAL') return translate('signup.p36.reqOptional', language);
                return translate('signup.p36.reqGoLive', language);
              })()}
            </Text>

            {slot.doc?.rejectionReason ? (
              <Text style={styles.errorText}>{slot.doc.rejectionReason}</Text>
            ) : null}
            {slot.error ? <Text style={styles.errorText}>{slot.error}</Text> : null}

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              {slot.state === 'FAILED' ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, { flex: 1, minHeight: 42, backgroundColor: colors.danger }]}
                  onPress={() => void handleRetry(spec.type)}
                >
                  <Ionicons name="refresh-outline" size={16} color={colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>{t('signupDocRetryBtn')}</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[
                    slot.state === 'UPLOADED' ? styles.secondaryBtn : styles.primaryBtn,
                    { flex: 1, minHeight: 42 },
                    slot.state === 'UPLOADING' && { opacity: 0.7 },
                  ]}
                  onPress={() => void handlePickAndUpload(spec.type)}
                  disabled={slot.state === 'UPLOADING'}
                >
                  {slot.state === 'UPLOADING' ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <>
                      <Ionicons
                        name={slot.state === 'UPLOADED' ? 'checkmark-circle' : 'cloud-upload-outline'}
                        size={16}
                        color={slot.state === 'UPLOADED' ? colors.success : colors.onPrimary}
                      />
                      <Text
                        style={
                          slot.state === 'UPLOADED' ? styles.secondaryBtnText : styles.primaryBtnText
                        }
                      >
                        {slot.state === 'UPLOADED' ? t('signupDocReplaceBtn') : t('signupDocPickBtn')}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })}

      <TouchableOpacity
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}
        onPress={() => onChangeDraft({ uploadDocsLater: !draft.uploadDocsLater })}
      >
        <Ionicons
          name={draft.uploadDocsLater ? 'checkbox' : 'square-outline'}
          size={22}
          color={draft.uploadDocsLater ? colors.primary : colors.textMuted}
        />
        <Text style={[styles.label, { flex: 1 }]}>{t('signupUploadLaterToggle')}</Text>
      </TouchableOpacity>

      {(draft.uploadDocsLater || uploadedCount < 3) && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>{t('signupUploadLaterWarning')}</Text>
        </View>
      )}

      {!!formError && <Text style={styles.errorText}>{formError}</Text>}

      {!hideFooter && (
        <View style={styles.footerRow}>
          <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={onBack} disabled={isSaving || anyUploading}>
            <Text style={styles.secondaryBtnText}>{t('signupBack')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1.5 }, (isSaving || anyUploading) && { opacity: 0.7 }]}
            onPress={handleNext}
            disabled={isSaving || anyUploading}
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
