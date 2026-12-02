import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RequestedChangeItem } from '../../../types/domain';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { getItemLabel, parseStoredReason } from './reviewReasons';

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
        const reason = language === 'sw' ? summarySw || summaryEn : summaryEn || summarySw;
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
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>
          {language === 'sw'
            ? 'Msimamizi hawezi kukagua au kuidhinisha ombi lake mwenyewe.'
            : 'Administrators cannot review or approve their own application.'}
        </Text>
      )}

      {!canApprove && !isSelfApplication && (
        <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>
          {language === 'sw'
            ? 'Idhini inafunguka baada ya kukubali nyaraka zote 3 na picha 2 za duka.'
            : 'Approve unlocks once all 3 documents and both required store photos are accepted.'}
        </Text>
      )}

      {!!inlineError && <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>{inlineError}</Text>}

      {showRejectBox && (
        <View style={{ gap: 6, backgroundColor: colors.dangerSoft, padding: 10, borderRadius: Radii.sm }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: colors.danger }}>
            {language === 'sw' ? 'Sababu ya kukataa ombi (lazima):' : 'Reason for rejecting application (required):'}
          </Text>
          <TextInput
            style={{
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.danger,
              borderRadius: Radii.sm,
              padding: 8,
              fontSize: 12.5,
              color: colors.textPrimary,
            }}
            value={rejectReasonInput}
            onChangeText={(v) => {
              setRejectReasonInput(v);
              setInlineError('');
            }}
            placeholder={language === 'sw' ? 'Andika sababu...' : 'Enter rejection reason...'}
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity onPress={() => setShowRejectBox(false)} style={{ padding: 6 }}>
              <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                {language === 'sw' ? 'Ghairi' : 'Cancel'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ backgroundColor: colors.danger, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radii.sm }}
              onPress={() => {
                if (!rejectReasonInput.trim()) {
                  setInlineError(language === 'sw' ? 'Sababu inahitajika.' : 'Rejection reason is required.');
                  return;
                }
                setConfirmMode('REJECT');
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onPrimary }}>
                {language === 'sw' ? 'Endelea Kukataa' : 'Continue Reject'}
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
              fontSize: 12.5,
              fontWeight: '800',
              color: canApprove && !isSelfApplication ? colors.onPrimary : colors.textMuted,
            }}
          >
            {language === 'sw' ? 'Idhinisha' : 'Approve'}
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
              fontSize: 12,
              fontWeight: '800',
              color: rejectedItems.length > 0 && !isSelfApplication ? colors.onPrimary : colors.textMuted,
            }}
          >
            {language === 'sw'
              ? `Rudisha marekebisho (${rejectedItems.length})`
              : `Send back (${rejectedItems.length})`}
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
          <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.danger }}>
            {language === 'sw' ? 'Kataa' : 'Reject'}
          </Text>
        </TouchableOpacity>
      </View>

      <ConfirmSheet
        visible={confirmMode !== null}
        title={
          confirmMode === 'APPROVE'
            ? language === 'sw'
              ? 'Idhinisha ombi hili?'
              : 'Approve this application?'
            : confirmMode === 'CHANGES'
            ? language === 'sw'
              ? 'Rudisha kwa marekebisho?'
              : 'Send back for changes?'
            : language === 'sw'
            ? 'Kataa ombi hili?'
            : 'Reject this application?'
        }
        message={
          confirmMode === 'APPROVE'
            ? language === 'sw'
              ? 'Mmiliki atapokea SMS na arifa, na akaunti ya mgahawa itafunguliwa kwa maandalizi.'
              : 'The owner will receive an SMS & push notification and their private setup workspace will open.'
            : confirmMode === 'CHANGES'
            ? language === 'sw'
              ? `Vitu vilivyokataliwa pekee vitafunguliwa upya:\n${summarySw}`
              : `Only the rejected items will be reopened:\n${summaryEn}`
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
