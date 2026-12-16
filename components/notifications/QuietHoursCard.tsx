import React from 'react';
import { View, Text, Switch, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { translate } from '../../i18n/translate';
import { Language } from '../../context/LanguageContext';
import {
  QUIET_HOURS_START_OPTIONS,
  QUIET_HOURS_END_OPTIONS,
} from '../../utils/notificationSettingsMapping';

interface QuietHoursCardProps {
  language: Language;
  enabled: boolean;
  start: string;
  end: string;
  onToggleEnabled: (val: boolean) => void;
  onChangeStart: (val: string) => void;
  onChangeEnd: (val: string) => void;
}

export const QuietHoursCard: React.FC<QuietHoursCardProps> = ({
  language,
  enabled,
  start,
  end,
  onToggleEnabled,
  onChangeStart,
  onChangeEnd,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <>
      <Text style={styles.sectionHeader}>
        {translate('notifications.settings.quietHoursSection', language)}
      </Text>
      <View style={styles.groupCard}>
        <View style={[styles.settingRow, !enabled && { borderBottomWidth: 0 }]}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingLabel}>
              {translate('notifications.settings.quietHoursTitle', language)}
            </Text>
            <Text style={styles.settingSub}>
              {translate('notifications.settings.quietHoursDesc', language)}
            </Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={onToggleEnabled}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>
        {enabled && (
          <View style={styles.quietPickerWrap}>
            <Text style={styles.quietLabel}>
              {translate('notifications.settings.quietHoursFrom', language)}
            </Text>
            <View style={styles.chipRow}>
              {QUIET_HOURS_START_OPTIONS.map((tOpt) => {
                const active = start === tOpt;
                return (
                  <TouchableOpacity
                    key={tOpt}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => onChangeStart(tOpt)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {tOpt.slice(0, 5)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.quietLabel, { marginTop: 8 }]}>
              {translate('notifications.settings.quietHoursTo', language)}
            </Text>
            <View style={styles.chipRow}>
              {QUIET_HOURS_END_OPTIONS.map((tOpt) => {
                const active = end === tOpt;
                return (
                  <TouchableOpacity
                    key={tOpt}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => onChangeEnd(tOpt)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {tOpt.slice(0, 5)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
      </View>
    </>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    sectionHeader: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: Spacing.sm,
      marginTop: Spacing.md,
    },
    groupCard: {
      backgroundColor: colors.surface,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      paddingHorizontal: Spacing.md,
      marginBottom: Spacing.md,
      ...Shadows.sm,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    settingTextWrap: {
      flex: 1,
      marginRight: Spacing.md,
    },
    settingLabel: {
      fontSize: Typography.body.fontSize,
      fontWeight: '600',
      color: colors.text,
    },
    settingSub: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      lineHeight: 16,
      marginTop: 2,
    },
    quietPickerWrap: {
      paddingVertical: Spacing.md,
    },
    quietLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 6,
    },
    chipRow: {
      flexDirection: 'row',
      gap: 8,
      flexWrap: 'wrap',
    },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
    },
    chipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    chipText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    chipTextActive: {
      color: colors.primary,
    },
  });
}
