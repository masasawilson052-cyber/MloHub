import { Typography } from '../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { StoreEvidenceKind } from '../../types/domain';
import { StoreEvidenceSlotStatus } from './signupTypes';
import { SignupStyles } from './signupStyles';

import { translate } from '../../i18n/translate';
interface Props {
  kind: StoreEvidenceKind;
  required: boolean;
  title: string;
  description: string;
  icon: 'storefront-outline' | 'flame-outline' | 'videocam-outline';
  slot: StoreEvidenceSlotStatus;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onCapture: () => void;
}

export const StoreEvidenceSlotCard: React.FC<Props> = ({
  kind,
  required,
  title,
  description,
  icon,
  slot,
  t,
  colors,
  styles,
  onCapture,
}) => {
  const isVideo = kind === 'VIDEO';
  const isWeb = Platform.OS === 'web';
  const isUploading = slot.state === 'UPLOADING';
  const isUploaded = slot.state === 'UPLOADED';
  const isFailed = slot.state === 'FAILED';
  const ev = slot.evidence;

  const badgeText = required ? t('signupEvidenceRequiredTag') : t('signupEvidenceRecommendedTag');
  const actionLabel = isFailed
    ? t('signupRetry')
    : isUploaded
    ? t('signupEvidenceRetakeBtn')
    : isWeb
    ? isVideo
      ? t('signupEvidenceUploadVideoBtn')
      : t('signupEvidenceUploadPhotoBtn')
    : isVideo
    ? t('signupEvidenceRecordVideoBtn')
    : t('signupEvidenceCapturePhotoBtn');

  return (
    <View style={styles.docCard}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Ionicons name={icon} size={20} color={colors.primary} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <Text style={styles.label}>{title}</Text>
            <View
              style={[
                styles.verifiedPill,
                {
                  paddingVertical: 3,
                  backgroundColor: required ? colors.primarySoft : colors.warningSoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.verifiedPillText,
                  { fontSize: Typography.caption.fontSize, color: required ? colors.primary : colors.warning },
                ]}
              >
                {badgeText}
              </Text>
            </View>
          </View>
          <Text style={styles.helperText}>{description}</Text>
        </View>
      </View>

      {isUploading && (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.helperText}>
              {t('signupDocStatusUploading')} {slot.progress != null ? `${slot.progress}%` : ''}
            </Text>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
          <View style={styles.progressBarTrack}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${Math.max(8, Math.min(100, slot.progress ?? 15))}%` },
              ]}
            />
          </View>
        </View>
      )}

      {isUploaded && ev && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <View
            style={[
              styles.verifiedPill,
              {
                paddingVertical: 3,
                backgroundColor:
                  ev.status === 'REJECTED'
                    ? colors.dangerSoft
                    : colors.successSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.verifiedPillText,
                { fontSize: Typography.caption.fontSize, color: ev.status === 'REJECTED' ? colors.danger : colors.success },
              ]}
            >
              {ev.status === 'ACCEPTED'
                ? t('signupEvidenceAccepted')
                : ev.status === 'REJECTED'
                ? t('signupEvidenceRejected')
                : t('signupDocStatusUploaded')}
            </Text>
          </View>
          <View
            style={[
              styles.verifiedPill,
              {
                paddingVertical: 3,
                backgroundColor: ev.liveCapture ? colors.successSoft : colors.warningSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.verifiedPillText,
                { fontSize: Typography.caption.fontSize, color: ev.liveCapture ? colors.success : colors.warning },
              ]}
            >
              {ev.liveCapture ? t('signupEvidenceLiveBadge') : t('signupEvidenceNotLiveBadge')}
            </Text>
          </View>
          {ev.distanceFromPinM != null && (
            <Text style={styles.helperText}>
              • {Math.round(ev.distanceFromPinM)} {t('signupEvidenceDistanceFromPin')}
            </Text>
          )}
          {ev.durationSeconds != null && (
            <Text style={styles.helperText}>• {Math.round(ev.durationSeconds)}{translate("customer.payment.waiting.secondsUnit")}</Text>
          )}
        </View>
      )}

      {ev?.status === 'REJECTED' && !!ev.rejectReason && (
        <Text style={styles.errorText}>{ev.rejectReason}</Text>
      )}

      {isFailed && !!slot.error && <Text style={styles.errorText}>{slot.error}</Text>}

      <TouchableOpacity
        style={[styles.secondaryBtn, isUploading && { opacity: 0.6 }]}
        onPress={onCapture}
        disabled={isUploading}
      >
        <Ionicons
          name={isFailed ? 'refresh-outline' : isVideo ? 'videocam-outline' : 'camera-outline'}
          size={18}
          color={colors.primary}
        />
        <Text style={styles.secondaryBtnText}>{actionLabel}</Text>
      </TouchableOpacity>
    </View>
  );
};
