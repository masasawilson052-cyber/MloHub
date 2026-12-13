import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';

interface Props {
  restaurantId: string;
  restaurantName: string;
  isPublished?: boolean;
  readiness: RestaurantLaunchReadiness | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onApproveLaunch?: (restaurantId: string) => Promise<void>;
  onRequestLaunchCorrections?: (restaurantId: string, reason: string) => Promise<void>;
  onDone: () => void;
}

export const LaunchReviewDecisionBar: React.FC<Props> = ({
  restaurantId,
  restaurantName,
  isPublished,
  readiness,
  language,
  colors,
  onApproveLaunch,
  onRequestLaunchCorrections,
  onDone,
}) => {
  const isSw = language === 'sw';
  const { showToast } = useToast();
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [correctionsMode, setCorrectionsMode] = useState(false);
  const [correctionsReason, setCorrectionsReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  if (isPublished) return null;

  const canApprove = Boolean(
    onApproveLaunch &&
      readiness?.canSubmitForReview &&
      readiness?.hasVerifiedPayoutDestination
  );

  const handleConfirmApprove = async () => {
    if (!onApproveLaunch) return;
    setBusy(true);
    setErrMsg('');
    try {
      await onApproveLaunch(restaurantId);
      setConfirmApproveOpen(false);
      showToast({
        message: translate("admin.launchReviewDecision.hasBeenPublishedLive", isSw ? 'sw' : 'en', { v0: restaurantName }),
        type: 'success',
      });
      onDone();
    } catch (err: any) {
      const msg = err?.message || (translate("admin.launchReviewDecision.failedToApproveLaunch", isSw ? 'sw' : 'en'));
      setErrMsg(msg);
      showToast({ message: msg, type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleSendCorrections = async () => {
    if (!onRequestLaunchCorrections) return;
    if (correctionsReason.trim().length < 5) {
      setErrMsg(
        translate("admin.launchReviewDecision.enterClearCorrectionInstructions", isSw ? 'sw' : 'en')
      );
      return;
    }
    setBusy(true);
    setErrMsg('');
    try {
      await onRequestLaunchCorrections(restaurantId, correctionsReason.trim());
      setCorrectionsMode(false);
      setCorrectionsReason('');
      showToast({
        message: translate("admin.launchReviewDecision.launchCorrectionInstructionsSent", isSw ? 'sw' : 'en'),
        type: 'success',
      });
      onDone();
    } catch (err: any) {
      const msg = err?.message || (translate("admin.launchReviewDecision.failedToSendCorrections", isSw ? 'sw' : 'en'));
      setErrMsg(msg);
      showToast({ message: msg, type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      {!canApprove && onApproveLaunch && (
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.warning, fontWeight: '700' }}>
          {!readiness?.hasVerifiedPayoutDestination
            ? translate("admin.launchReviewDecision.verifyThePayoutAccount", isSw ? 'sw' : 'en')
            : translate("admin.launchReviewDecision.allLaunchReadinessRequirements", isSw ? 'sw' : 'en')}
        </Text>
      )}

      {!!errMsg && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      {correctionsMode ? (
        <View style={{ backgroundColor: colors.card, borderRadius: Radii.md, padding: 10, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
            {translate("admin.launchReviewDecision.correctionInstructionsForThe", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: Radii.sm,
              padding: 10,
              minHeight: 72,
              textAlignVertical: 'top',
              color: colors.textPrimary,
              backgroundColor: colors.surface,
            }}
            value={correctionsReason}
            onChangeText={setCorrectionsReason}
            multiline
            placeholder={
              translate("admin.launchReviewDecision.eGMPesa", isSw ? 'sw' : 'en')
            }
            placeholderTextColor={colors.textMuted}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity
              style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radii.sm, borderWidth: 1, borderColor: colors.border }}
              onPress={() => setCorrectionsMode(false)}
              disabled={busy}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
                {translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radii.sm, backgroundColor: colors.primary }}
              onPress={() => void handleSendCorrections()}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
                  {translate("admin.launchReviewDecision.sendCorrections", isSw ? 'sw' : 'en')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {onRequestLaunchCorrections && (
            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 11,
                borderRadius: Radii.md,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
              }}
              onPress={() => setCorrectionsMode(true)}
              disabled={busy}
            >
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                {translate("admin.launchReviewDecision.requestCorrections", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
          )}
          {onApproveLaunch && (
            <TouchableOpacity
              style={{
                flex: 1.4,
                paddingVertical: 11,
                borderRadius: Radii.md,
                backgroundColor: canApprove ? colors.success : colors.surfaceInteractive,
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 6,
              }}
              onPress={() => setConfirmApproveOpen(true)}
              disabled={!canApprove || busy}
            >
              <Ionicons
                name="checkmark-done-circle"
                size={16}
                color={canApprove ? colors.onPrimary : colors.textMuted}
              />
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: canApprove ? colors.onPrimary : colors.textMuted }}>
                {translate("admin.launchReviewDecision.approveLaunchGateB", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <ConfirmSheet
        visible={confirmApproveOpen}
        title={translate("admin.launchReviewDecision.approveRestaurantLaunch", isSw ? 'sw' : 'en')}
        message={
          translate("admin.launchReviewDecision.approveGateBLaunch", isSw ? 'sw' : 'en', { v0: restaurantName })
        }
        confirmLabel={translate("admin.launchReviewDecision.approvePublish", isSw ? 'sw' : 'en')}
        cancelLabel={translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}
        isLoading={busy}
        onConfirm={() => void handleConfirmApprove()}
        onCancel={() => setConfirmApproveOpen(false)}
      />
    </View>
  );
};
