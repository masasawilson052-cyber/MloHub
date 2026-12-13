import { Typography } from '../../../theme/typography';
import { pickLocalized } from '../../../i18n/translate';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RequestedChangeItem } from '../../../types/domain';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { getItemLabel, parseStoredReason } from './reviewReasons';
import { translate } from '../../../i18n/translate';

interface Props {
  canApprove: boolean;
  isSelfApplication: boolean;
  rejectedItems: RequestedChangeItem[];
  isProcessing: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onApprove: () => Promise<void>;
  onSendBack: (reason: string, items: RequestedChangeItem[]) => Promise<void>;
  onReject: (reason: string) => Promise<void>;
}

export const ReviewDecisionBar: React.FC<Props> = ({
  canApprove,
  isSelfApplication,
  rejectedItems,
  isProcessing,
  language,
  colors,
  onApprove,
  onSendBack,
  onReject,
}) => {
  const [confirmMode, setConfirmMode] = useState<'APPROVE' | 'CHANGES' | 'REJECT' | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const summaryEn = rejectedItems
    .map((it) => `${getItemLabel(it.key, 'en')}: ${parseStoredReason(it.reason, 'en')}`)
    .join('; ');
  const summarySw = rejectedItems
    .map((it) => `${getItemLabel(it.key, 'sw')}: ${parseStoredReason(it.reason, 'sw')}`)
    .join('; ');

  const handleConfirm = async () => {
    setInlineError('');
    try {
      if (confirmMode === 'APPROVE') {
        await onApprove();
      } else if (confirmMode === 'CHANGES') {
        const reason = pickLocalized(language, summaryEn || summarySw, summarySw || summaryEn);
        await onSendBack(reason, rejectedItems);
      } else if (confirmMode === 'REJECT') {
        await onReject(rejectReasonInput.trim());
        setRejectReasonInput('');
        setShowRejectBox(false);
      }
      setConfirmMode(null);
    } catch (err: any) {
      setConfirmMode(null);
      setInlineError(err?.message || 'Action failed');
    }
  };

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.card,
        padding: 12,
        gap: 8,
      }}
    >
      {isSelfApplication && (
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.danger }}>
          {translate("admin.reviewDecision.administratorsCannotReviewOr", language)}
        </Text>
      )}

      {!canApprove && !isSelfApplication && (
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
          {translate("admin.reviewDecision.approveUnlocksOnceAll", language)}
        </Text>
      )}

      {!!inlineError && <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.danger }}>{inlineError}</Text>}

      {showRejectBox && (
        <View style={{ gap: 6, backgroundColor: colors.dangerSoft, padding: 10, borderRadius: Radii.sm }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
            {translate("admin.reviewDecision.reasonForRejectingApplication", language)}
          </Text>
          <TextInput
            style={{
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.danger,
              borderRadius: Radii.sm,
              padding: 8,
              fontSize: Typography.bodySmall.fontSize,
              color: colors.textPrimary,
            }}
            value={rejectReasonInput}
            onChangeText={(v) => {
              setRejectReasonInput(v);
              setInlineError('');
            }}
            placeholder={translate("admin.reviewDecision.enterRejectionReason", language)}
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity onPress={() => setShowRejectBox(false)} style={{ padding: 6 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                {translate("admin.adminRestaurantHealth.cancel", language)}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ backgroundColor: colors.danger, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radii.sm }}
              onPress={() => {
                if (!rejectReasonInput.trim()) {
                  setInlineError(translate("admin.reviewDecision.rejectionReasonIsRequired", language));
                  return;
                }
                setConfirmMode('REJECT');
              }}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
                {translate("admin.reviewDecision.continueReject", language)}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <TouchableOpacity
          style={{
            flex: 1,
            minWidth: 110,
            minHeight: 44,
            borderRadius: Radii.sm,
            backgroundColor: canApprove && !isSelfApplication ? colors.success : colors.surfaceInteractive,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 10,
          }}
          disabled={!canApprove || isSelfApplication || isProcessing}
          onPress={() => setConfirmMode('APPROVE')}
        >
          <Text
            style={{
              fontSize: Typography.bodySmall.fontSize,
              fontWeight: '800',
              color: canApprove && !isSelfApplication ? colors.onPrimary : colors.textMuted,
            }}
          >
            {translate("admin.reviewDecision.approve", language)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={{
            flex: 1.2,
            minWidth: 140,
            minHeight: 44,
            borderRadius: Radii.sm,
            backgroundColor: rejectedItems.length > 0 && !isSelfApplication ? colors.warning : colors.surfaceInteractive,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 10,
          }}
          disabled={rejectedItems.length === 0 || isSelfApplication || isProcessing}
          onPress={() => setConfirmMode('CHANGES')}
        >
          <Text
            style={{
              fontSize: Typography.caption.fontSize,
              fontWeight: '800',
              color: rejectedItems.length > 0 && !isSelfApplication ? colors.onPrimary : colors.textMuted,
            }}
          >
            {translate("admin.reviewDecision.sendBack", language, { v0: rejectedItems.length })}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={{
            minWidth: 90,
            minHeight: 44,
            borderRadius: Radii.sm,
            borderWidth: 1,
            borderColor: colors.danger,
            backgroundColor: colors.dangerSoft,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 10,
          }}
          disabled={isSelfApplication || isProcessing}
          onPress={() => setShowRejectBox((v) => !v)}
        >
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.danger }}>
            {translate("admin.reviewDecision.reject", language)}
          </Text>
        </TouchableOpacity>
      </View>

      <ConfirmSheet
        visible={confirmMode !== null}
        title={
          confirmMode === 'APPROVE'
            ? translate("admin.reviewDecision.approveThisApplication", language)
            : confirmMode === 'CHANGES'
            ? translate("admin.reviewDecision.sendBackForChanges", language)
            : translate("admin.reviewDecision.rejectThisApplication", language)
        }
        message={
          confirmMode === 'APPROVE'
            ? translate("admin.reviewDecision.theOwnerWillReceive", language)
            : confirmMode === 'CHANGES'
            ? translate("admin.reviewDecision.onlyTheRejectedItems", language, { v0: summarySw, v1: summaryEn })
            : rejectReasonInput.trim()
        }
        confirmVariant={confirmMode === 'REJECT' ? 'danger' : 'primary'}
        isLoading={isProcessing}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setConfirmMode(null)}
      />
    </View>
  );
};
