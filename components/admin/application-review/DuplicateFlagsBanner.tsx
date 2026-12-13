import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { ApplicationDuplicateFlag } from '../../../types/domain';
import { translate } from '../../../i18n/translate';

interface Props {
  flags: ApplicationDuplicateFlag[];
  isChecking: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onRunCheck: () => void;
  onInspectApplication?: (applicationId: string) => void;
  onInspectRestaurant?: (restaurantId: string) => void;
}

export const DuplicateFlagsBanner: React.FC<Props> = ({
  flags,
  isChecking,
  language,
  colors,
  onRunCheck,
  onInspectApplication,
  onInspectRestaurant,
}) => {
  const hasFlags = flags.length > 0;

  return (
    <View
      style={{
        borderWidth: 1.5,
        borderColor: hasFlags ? colors.danger : colors.border,
        backgroundColor: hasFlags ? colors.dangerSoft : colors.surface,
        borderRadius: Radii.md,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <Ionicons
            name={hasFlags ? 'warning' : 'shield-checkmark-outline'}
            size={18}
            color={hasFlags ? colors.danger : colors.success}
          />
          <Text
            style={{
              fontSize: Typography.bodySmall.fontSize,
              fontWeight: '800',
              color: hasFlags ? colors.danger : colors.textPrimary,
              flex: 1,
            }}
          >
            {hasFlags
              ? translate("admin.duplicateFlagsBanner.duplicateCopyFlags", language, { v0: flags.length })
              : translate("admin.duplicateFlagsBanner.duplicateCopyCheckClean", language)}
          </Text>
        </View>

        <TouchableOpacity
          style={{
            backgroundColor: hasFlags ? colors.danger : colors.primary,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: Radii.sm,
          }}
          onPress={onRunCheck}
          disabled={isChecking}
        >
          {isChecking ? (
            <ActivityIndicator size="small" color={colors.onPrimary} />
          ) : (
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.onPrimary }}>
              {translate("admin.duplicateFlagsBanner.runCheck", language)}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {flags.map((flag, idx) => {
        const isRestMatch = flag.source === 'RESTAURANT';
        const isAppMatch = flag.source === 'APPLICATION' || flag.source === 'STORE_EVIDENCE';
        const canJump = (isRestMatch && Boolean(onInspectRestaurant)) || (isAppMatch && Boolean(onInspectApplication));

        return (
          <View
            key={`${flag.type}-${flag.match_id}-${idx}`}
            style={{
              backgroundColor: colors.card,
              borderRadius: Radii.sm,
              borderWidth: 1,
              borderColor: colors.danger,
              padding: 9,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>{flag.type}</Text>
              {canJump && (
                <TouchableOpacity
                  onPress={() => {
                    if (isRestMatch && onInspectRestaurant) onInspectRestaurant(flag.match_id);
                    else if (isAppMatch && onInspectApplication) onInspectApplication(flag.match_id);
                  }}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.primary }}>
                    {isRestMatch
                      ? translate("admin.duplicateFlagsBanner.openRestaurant", language)
                      : translate("admin.duplicateFlagsBanner.openApplication", language)}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary }}>{flag.detail}</Text>
          </View>
        );
      })}
    </View>
  );
};
