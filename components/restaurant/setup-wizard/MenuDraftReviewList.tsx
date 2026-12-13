import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { AiMenuDraftDish } from '../../../services/MenuImportService';
import { translate } from '../../../i18n/translate';

interface Props {
  drafts: AiMenuDraftDish[];
  aiEnabled: boolean;
  describingId: string | null;
  saving: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onChangeDraft: (id: string, patch: Partial<AiMenuDraftDish>) => void;
  onRemoveDraft: (id: string) => void;
  onGenerateDescription: (draft: AiMenuDraftDish) => void;
  onSaveAll: () => void;
}

export const MenuDraftReviewList: React.FC<Props> = ({
  drafts,
  aiEnabled,
  describingId,
  saving,
  language,
  colors,
  onChangeDraft,
  onRemoveDraft,
  onGenerateDescription,
  onSaveAll,
}) => {
  const isSw = language === 'sw';
  if (drafts.length === 0) return null;

  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.sm, padding: 10 }}>
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.warning }}>
          {translate("restaurant.menuDraftReviewList.reviewDraftsNothingIs", isSw ? 'sw' : 'en', { v0: drafts.length })}
        </Text>
      </View>

      {drafts.map((d) => {
        const isDescribing = describingId === d.id;
        return (
          <View
            key={d.id}
            style={{
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: Radii.md,
              padding: 10,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <TextInput
                style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingVertical: 4 }}
                value={isSw ? d.nameSw || d.name : d.name}
                onChangeText={(v) => onChangeDraft(d.id, isSw ? { nameSw: v, name: d.name || v } : { name: v })}
                placeholder={translate("restaurant.menuDraftReviewList.dishName", isSw ? 'sw' : 'en')}
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity accessibilityLabel="Action" onPress={() => onRemoveDraft(d.id)} style={{ padding: 4 }}>
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>{translate("portal.ui.tzs")}</Text>
              <TextInput
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: !d.priceTzs.trim() ? colors.danger : colors.border,
                  borderRadius: Radii.sm,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  fontSize: Typography.bodySmall.fontSize,
                  fontWeight: '700',
                  color: colors.textPrimary,
                  backgroundColor: colors.surface,
                }}
                keyboardType="number-pad"
                value={d.priceTzs}
                onChangeText={(v) => onChangeDraft(d.id, { priceTzs: v.replace(/[^0-9]/g, '') })}
                placeholder={translate("restaurant.menuDraftReviewList.enterPriceRequired", isSw ? 'sw' : 'en')}
                placeholderTextColor={colors.textMuted}
              />
            </View>

            <TextInput
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: Radii.sm,
                padding: 8,
                fontSize: Typography.caption.fontSize,
                color: colors.textPrimary,
                backgroundColor: colors.surface,
              }}
              multiline
              value={isSw ? d.descriptionSw : d.descriptionEn}
              onChangeText={(v) =>
                onChangeDraft(d.id, isSw ? { descriptionSw: v } : { descriptionEn: v })
              }
              placeholder={translate("restaurant.menuDraftReviewList.dishDescription", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
            />

            {aiEnabled && (
              <TouchableOpacity
                style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}
                onPress={() => onGenerateDescription(d)}
                disabled={isDescribing}
              >
                {isDescribing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                      {translate("restaurant.menuDraftReviewList.writeDescription", isSw ? 'sw' : 'en')}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      <TouchableOpacity
        style={{ backgroundColor: colors.success, borderRadius: Radii.md, paddingVertical: 13, alignItems: 'center' }}
        onPress={onSaveAll}
        disabled={saving}
      >
        {saving ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: Typography.bodySmall.fontSize }}>
            {translate("restaurant.menuDraftReviewList.saveTheseDishes", isSw ? 'sw' : 'en', { v0: drafts.length })}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};
