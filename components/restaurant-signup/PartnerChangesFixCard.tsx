import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import {
  RequestedChangeItem,
  StoreEvidenceKind,
  VerificationDocumentType,
} from '../../types/domain';
import {
  pickVerificationDocument,
  uploadVerificationDocument,
  recordVerificationDocument,
} from '../../services/MerchantVerificationService';
import {
  captureStoreEvidenceMedia,
  uploadAndRecordStoreEvidence,
} from '../../services/StoreEvidenceService';
import { ApplicationRepository } from '../../repositories/applications.repository';
import { SignupStyles } from './signupStyles';
import { getItemLabel, parseStoredReason } from '../admin/application-review/reviewReasons';

interface Props {
  applicationId: string;
  userId: string;
  items: RequestedChangeItem[];
  fallbackReason?: string;
  language: 'en' | 'sw';
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onResubmitted: () => Promise<void>;
  onOpenFullForm: () => void;
}

export const PartnerChangesFixCard: React.FC<Props> = ({
  applicationId,
  userId,
  items,
  fallbackReason,
  language,
  t,
  colors,
  styles,
  onResubmitted,
  onOpenFullForm,
}) => {
  const [fixedKeys, setFixedKeys] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleFixItem = async (item: RequestedChangeItem) => {
    setErrMsg('');
    setBusyKey(item.key);
    try {
      if (item.kind === 'DOCUMENT') {
        const picked = await pickVerificationDocument();
        if (!picked) return;
        const { path } = await uploadVerificationDocument({
          userId,
          applicationId,
          documentType: item.key,
          uri: picked.uri,
          mimeType: picked.mimeType,
        });
        await recordVerificationDocument({
          applicationId,
          ownerUserId: userId,
          documentType: item.key as VerificationDocumentType,
          storagePath: path,
        });
      } else {
        const media = await captureStoreEvidenceMedia(item.key as StoreEvidenceKind);
        if (!media) return;
        await uploadAndRecordStoreEvidence({
          userId,
          applicationId,
          kind: item.key as StoreEvidenceKind,
          media,
        });
      }
      setFixedKeys((prev) => ({ ...prev, [item.key]: true }));
    } catch (err: any) {
      setErrMsg(err?.message || t('signupDocStatusFailed'));
    } finally {
      setBusyKey(null);
    }
  };

  const allFixed = items.length > 0 && items.every((it) => fixedKeys[it.key]);

  const handleResubmit = async () => {
    setErrMsg('');
    setSubmitting(true);
    try {
      await ApplicationRepository.submitDraft(applicationId);
      await onResubmitted();
    } catch (err: any) {
      setErrMsg(err?.message || t('portalErrorTitle'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.warningBox}>
      <Text style={styles.bannerTitle}>{t('appStatusChangesBoxTitle')}</Text>
      {items.length === 0 ? (
        <>
          {!!fallbackReason && <Text style={styles.warningText}>• {fallbackReason}</Text>}
          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 6 }]} onPress={onOpenFullForm}>
            <Text style={styles.primaryBtnText}>{t('appStatusFixAndContinueBtn')}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          {items.map((item) => {
            const isFixed = Boolean(fixedKeys[item.key]);
            const isBusy = busyKey === item.key;
            const reasonText =
              language === 'sw'
                ? item.reason_sw || parseStoredReason(item.reason, 'sw')
                : item.reason_en || parseStoredReason(item.reason, 'en');

            return (
              <View
                key={`${item.kind}-${item.key}`}
                style={{
                  backgroundColor: colors.card,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: isFixed ? colors.success : colors.warning,
                  padding: 10,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.label}>{getItemLabel(item.key, language)}</Text>
                  {isFixed && <Ionicons name="checkmark-circle" size={18} color={colors.success} />}
                </View>
                {!!reasonText && <Text style={styles.errorText}>{reasonText}</Text>}
                <TouchableOpacity
                  style={[styles.secondaryBtn, isBusy && { opacity: 0.6 }]}
                  onPress={() => void handleFixItem(item)}
                  disabled={isBusy}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>
                      {isFixed
                        ? language === 'sw'
                          ? 'Imepakiwa upya ✓'
                          : 'Re-uploaded ✓'
                        : language === 'sw'
                        ? 'Pakia upya kipengele hiki'
                        : 'Re-upload this item'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })}

          {!!errMsg && <Text style={styles.errorText}>{errMsg}</Text>}

          <TouchableOpacity
            style={[styles.primaryBtn, { marginTop: 4, opacity: allFixed && !submitting ? 1 : 0.65 }]}
            onPress={() => void handleResubmit()}
            disabled={!allFixed || submitting}
          >
            {submitting ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryBtnText}>
                {language === 'sw' ? 'Tuma ombi tena' : 'Resubmit application'}
              </Text>
            )}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
};
