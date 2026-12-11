import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { useToast } from '../../../context/ToastContext';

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
        message: isSw
          ? `"${restaurantName}" umezinduliwa rasmi!`
          : `"${restaurantName}" has been published live!`,
        type: 'success',
      });
      onDone();
    } catch (err: any) {
      const msg = err?.message || (isSw ? 'Imeshindwa kuidhinisha uzinduzi.' : 'Failed to approve launch.');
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
        isSw
          ? 'Andika maelekezo ya marekebisho kabla ya kutuma.'
          : 'Enter clear correction instructions before sending.'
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
        message: isSw
          ? 'Marekebisho yametumwa kwa mmiliki wa mgahawa.'
          : 'Launch correction instructions sent to merchant.',
        type: 'success',
      });
      onDone();
    } catch (err: any) {
      const msg = err?.message || (isSw ? 'Imeshindwa kutuma marekebisho.' : 'Failed to send corrections.');
      setErrMsg(msg);
      showToast({ message: msg, type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      {!canApprove && onApproveLaunch && (
        <Text style={{ fontSize: 11.5, color: colors.warning, fontWeight: '700' }}>
          {!readiness?.hasVerifiedPayoutDestination
            ? isSw
              ? 'Hakiki kwanza jina la akaunti ya malipo (Kadi ya 4) kabla ya kuidhinisha uzinduzi.'
              : 'Verify the payout account name (Card 4) before approving launch.'
            : isSw
            ? 'Vigezo vyote vya utayari (100%) lazima vikamilike kabla ya kuidhinisha.'
            : 'All launch readiness requirements (100%) must be met before approving.'}
        </Text>
      )}

      {!!errMsg && <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      {correctionsMode ? (
        <View style={{ backgroundColor: colors.card, borderRadius: Radii.md, padding: 10, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textPrimary }}>
            {isSw ? 'Maelekezo ya marekebisho kwa mmiliki:' : 'Correction instructions for the owner:'}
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
              isSw
                ? 'Mfano: Jina la namba ya M-Pesa halifanani na jina la mmiliki...'
                : 'e.g. M-Pesa registered name does not match owner/business...'
            }
            placeholderTextColor={colors.textMuted}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity
              style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radii.sm, borderWidth: 1, borderColor: colors.border }}
              onPress={() => setCorrectionsMode(false)}
              disabled={busy}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textSecondary }}>
                {isSw ? 'Ghairi' : 'Cancel'}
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
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onPrimary }}>
                  {isSw ? 'Tuma Marekebisho' : 'Send Corrections'}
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
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textPrimary }}>
                {isSw ? 'Omba Marekebisho' : 'Request Corrections'}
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
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: canApprove ? colors.onPrimary : colors.textMuted }}>
                {isSw ? 'Idhinisha Kuzindua (Gate B)' : 'Approve Launch (Gate B)'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <ConfirmSheet
        visible={confirmApproveOpen}
        title={isSw ? 'Thibitisha Kuzindua Mgahawa' : 'Approve Restaurant Launch'}
        message={
          isSw
            ? `Una uhakika unataka kuzindua "${restaurantName}"? Mgahawa utaonekana kwa wateja wote mara moja (inahitaji AAL2).`
            : `Approve Gate B launch for "${restaurantName}"? The store will immediately go live for customers (requires AAL2).`
        }
        confirmLabel={isSw ? 'Idhinisha Sasa' : 'Approve & Publish'}
        cancelLabel={isSw ? 'Ghairi' : 'Cancel'}
        isLoading={busy}
        onConfirm={() => void handleConfirmApprove()}
        onCancel={() => setConfirmApproveOpen(false)}
      />
    </View>
  );
};
