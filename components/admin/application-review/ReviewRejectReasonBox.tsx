import { Typography } from '../../../theme/typography';
import { pickLocalized } from '../../../i18n/translate';
import React from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { REVIEW_REJECT_REASONS } from './reviewReasons';
import { translate } from '../../../i18n/translate';

interface Props {
  selectedCode: string;
  customNote: string;
  busy: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSelectCode: (code: string) => void;
  onChangeNote: (val: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ReviewRejectReasonBox: React.FC<Props> = ({
  selectedCode,
  customNote,
  busy,
  language,
  colors,
  onSelectCode,
  onChangeNote,
  onCancel,
  onConfirm,
}) => (
  <View
    style={{
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: Radii.sm,
      padding: 10,
      gap: 8,
    }}
  >
    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
      {translate("admin.reviewRejectReasonBox.chooseRejectionReason", language)}
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {REVIEW_REJECT_REASONS.map((r) => {
        const active = selectedCode === r.code;
        return (
          <TouchableOpacity
            key={r.code}
            style={{
              paddingHorizontal: 9,
              paddingVertical: 5,
              borderRadius: Radii.full,
              borderWidth: 1,
              borderColor: active ? colors.danger : colors.border,
              backgroundColor: active ? colors.dangerSoft : colors.surface,
            }}
            onPress={() => onSelectCode(r.code)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: active ? colors.danger : colors.textPrimary }}>
              {pickLocalized(language, r.labelEn, r.labelSw)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
    <TextInput
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: Radii.sm,
        padding: 8,
        fontSize: Typography.caption.fontSize,
        color: colors.textPrimary,
        backgroundColor: colors.appBackground,
      }}
      value={customNote}
      onChangeText={onChangeNote}
      placeholder={translate("admin.reviewRejectReasonBox.optionalNote", language)}
      placeholderTextColor={colors.textMuted}
    />
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
      <TouchableOpacity onPress={onCancel} style={{ padding: 6 }}>
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
          {translate("admin.adminRestaurantHealth.cancel", language)}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={{ backgroundColor: colors.danger, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radii.sm }}
        onPress={onConfirm}
        disabled={busy}
      >
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
          {translate("admin.reviewRejectReasonBox.confirmReject", language)}
        </Text>
      </TouchableOpacity>
    </View>
  </View>
);
