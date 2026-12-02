import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { ThemeColors } from '../../theme/palettes';
import { StoreEvidenceKind } from '../../types/domain';
import {
  captureStoreEvidenceMedia,
  uploadAndRecordStoreEvidence,
  CapturedStoreMedia,
} from '../../services/StoreEvidenceService';
import {
  StoreEvidenceSlotMap,
  StoreEvidenceSlotStatus,
  STORE_EVIDENCE_SPECS,
} from './signupTypes';
import { SignupStyles } from './signupStyles';
import { StoreEvidenceSlotCard } from './StoreEvidenceSlotCard';

interface Props {
  applicationId: string | null;
  userId: string;
  evidence: StoreEvidenceSlotMap;
  isSaving?: boolean;
  embedded?: boolean;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onUpdateSlot: (kind: StoreEvidenceKind, patch: StoreEvidenceSlotStatus) => void;
  onBack?: () => void;
  onNext?: () => Promise<void>;
}

export const Step5StoreEvidence: React.FC<Props> = ({
  applicationId,
  userId,
  evidence,
  isSaving = false,
  embedded = false,
  t,
  colors,
  styles,
  onUpdateSlot,
  onBack,
  onNext,
}) => {
  const [formError, setFormError] = useState('');
  const lastMediaRef = useRef<Partial<Record<StoreEvidenceKind, CapturedStoreMedia>>>({});

  const runUpload = async (kind: StoreEvidenceKind, media: CapturedStoreMedia) => {
    if (!applicationId || !userId) {
      onUpdateSlot(kind, { state: 'FAILED', error: t('portalErrorTitle') });
      return;
    }
    onUpdateSlot(kind, {
      state: 'UPLOADING',
      progress: 5,
      fileName: media.fileName,
      error: undefined,
    });
    try {
      const saved = await uploadAndRecordStoreEvidence({
        userId,
        applicationId,
        kind,
        media,
        onProgress: (percent) => {
          onUpdateSlot(kind, {
            state: 'UPLOADING',
            progress: percent,
            fileName: media.fileName,
          });
        },
      });
      delete lastMediaRef.current[kind];
      onUpdateSlot(kind, {
        state: 'UPLOADED',
        progress: 100,
        evidence: saved,
        fileName: media.fileName,
      });
    } catch (err: any) {
      onUpdateSlot(kind, {
        state: 'FAILED',
        fileName: media.fileName,
        error: err?.message || t('signupDocStatusFailed'),
      });
    }
  };

  const handleCaptureOrRetry = async (kind: StoreEvidenceKind) => {
    setFormError('');
    const current = evidence[kind];
    if (current?.state === 'FAILED' && lastMediaRef.current[kind]) {
      void runUpload(kind, lastMediaRef.current[kind]!);
      return;
    }

    try {
      const captured = await captureStoreEvidenceMedia(kind);
      if (!captured) return;
      lastMediaRef.current[kind] = captured;
      // Non-blocking upload: especially for video, never block the rest of the application
      void runUpload(kind, captured);
    } catch (err: any) {
      onUpdateSlot(kind, {
        state: 'FAILED',
        error: err?.message || t('signupDocStatusFailed'),
      });
    }
  };

  const handleNext = async () => {
    if (evidence.STOREFRONT?.state !== 'UPLOADED') {
      setFormError(t('signupEvidenceErrStorefrontRequired'));
      return;
    }
    if (evidence.KITCHEN?.state !== 'UPLOADED') {
      setFormError(t('signupEvidenceErrKitchenRequired'));
      return;
    }
    setFormError('');
    try {
      await onNext?.();
    } catch (err: any) {
      setFormError(err?.message || t('portalErrorTitle'));
    }
  };

  const isVideoUploading = evidence.VIDEO?.state === 'UPLOADING';

  return (
    <View style={styles.card}>
      <Text style={styles.stepTitle}>
        {embedded ? t('appStatusEvidenceSectionTitle') : t('signupStep5EvidenceTitle')}
      </Text>
      <Text style={styles.stepSub}>
        {embedded ? t('appStatusEvidenceSectionSub') : t('signupStep5EvidenceSub')}
      </Text>

      {STORE_EVIDENCE_SPECS.map((spec) => (
        <StoreEvidenceSlotCard
          key={spec.kind}
          kind={spec.kind}
          required={spec.required}
          title={t(spec.titleKey)}
          description={t(spec.descKey)}
          icon={spec.icon}
          slot={evidence[spec.kind]}
          t={t}
          colors={colors}
          styles={styles}
          onCapture={() => void handleCaptureOrRetry(spec.kind)}
        />
      ))}

      {isVideoUploading && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>{t('signupEvidenceVideoUploadingNote')}</Text>
        </View>
      )}

      {!!formError && <Text style={styles.errorText}>{formError}</Text>}

      {!embedded && (
        <View style={styles.footerRow}>
          <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={onBack} disabled={isSaving}>
            <Text style={styles.secondaryBtnText}>{t('signupBack')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1.5 }, isSaving && { opacity: 0.7 }]}
            onPress={() => void handleNext()}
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
