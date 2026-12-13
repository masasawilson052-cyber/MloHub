import { Typography } from '../../../theme/typography';
import React, { useState, useEffect } from 'react';
import { View, Text, Modal, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { translate } from '../../../i18n/translate';

export type LiveOpsActionKind =
  | 'NUDGE_ACCEPT'
  | 'PAUSE_BRANCH'
  | 'CANCEL_AND_REFUND'
  | 'MARK_ISSUE_HANDLED';

export interface PendingLiveOpsAction {
  kind: LiveOpsActionKind;
  targetId: string;
  titleEn: string;
  titleSw: string;
  subtitle: string;
}

interface Props {
  action: PendingLiveOpsAction | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

const QUICK_REASONS: Record<LiveOpsActionKind, { en: string; sw: string }[]> = {
  NUDGE_ACCEPT: [
    { en: 'Paid order waiting past accept deadline', sw: 'Oda iliyolipwa imepitiliza muda wa kukubali' },
    { en: 'Customer asking for confirmation', sw: 'Mteja anaulizia uthibitisho wa oda' },
  ],
  PAUSE_BRANCH: [
    { en: 'Restaurant tablet not answering for >3 min', sw: 'Tableti ya mgahawa haijibu zaidi ya dak 3' },
    { en: 'Kitchen overloaded / missing orders', sw: 'Jiko limezidiwa / linakosa oda' },
  ],
  CANCEL_AND_REFUND: [
    { en: 'Restaurant unreachable after deadline', sw: 'Mgahawa haupatikani baada ya muda kuisha' },
    { en: 'Item unavailable and customer requested refund', sw: 'Chakula hakipo na mteja ameomba kurejeshewa pesa' },
  ],
  MARK_ISSUE_HANDLED: [
    { en: 'Resolved directly with restaurant & customer', sw: 'Imetatuliwa moja kwa moja na mgahawa na mteja' },
    { en: 'Refund initiated and customer informed', sw: 'Marejesho yameanzishwa na mteja amejulishwa' },
  ],
};

export const LiveOpsActionModal: React.FC<Props> = ({
  action,
  language,
  colors,
  busy,
  onCancel,
  onConfirm,
}) => {
  const isSw = language === 'sw';
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setReason('');
    setErr('');
  }, [action?.targetId, action?.kind]);

  if (!action) return null;

  const isDestructive = action.kind === 'CANCEL_AND_REFUND' || action.kind === 'PAUSE_BRANCH';
  const presets = QUICK_REASONS[action.kind] || [];

  const handleSubmit = async () => {
    if (reason.trim().length < 3) {
      setErr(translate("admin.liveOpsAction.enterAReasonFor", isSw ? 'sw' : 'en'));
      return;
    }
    setErr('');
    try {
      await onConfirm(reason.trim());
    } catch (e: any) {
      setErr(e?.message || (translate("admin.liveOpsAction.actionFailed", isSw ? 'sw' : 'en')));
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 16 }}>
        <View style={{ maxWidth: 460, width: '100%', alignSelf: 'center', backgroundColor: colors.card, borderRadius: Radii.lg, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: isDestructive ? colors.danger : colors.textPrimary }}>
            {isSw ? action.titleSw : action.titleEn}
          </Text>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>{action.subtitle}</Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {presets.map((p) => (
              <TouchableOpacity
                key={p.en}
                style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radii.full }}
                onPress={() => setReason(isSw ? p.sw : p.en)}
              >
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.textPrimary }}>
                  {isSw ? p.sw : p.en}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, minHeight: 68, textAlignVertical: 'top', color: colors.textPrimary, backgroundColor: colors.surface }}
            placeholder={translate("admin.liveOpsAction.auditReasonRequiresAal2", isSw ? 'sw' : 'en')}
            placeholderTextColor={colors.textMuted}
            value={reason}
            onChangeText={setReason}
            multiline
          />

          {!!err && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{err}</Text>}

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity
              style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: Radii.sm, borderWidth: 1, borderColor: colors.border }}
              onPress={onCancel}
              disabled={busy}
            >
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textSecondary }}>
                {translate("admin.adminRestaurantHealth.cancel", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: Radii.sm, backgroundColor: isDestructive ? colors.danger : colors.primary }}
              onPress={() => void handleSubmit()}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.onPrimary }}>
                  {translate("admin.liveOpsAction.confirm", isSw ? 'sw' : 'en')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
