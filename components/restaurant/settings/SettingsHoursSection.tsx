import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, Switch, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { ThemeColors } from '../../../theme/palettes';
import { SettingsStyles } from './settingsStyles';
import { DaySchedule } from '../RestaurantSettings';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: SettingsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  activeBranch: any | null;
  hasConfiguredHours: boolean;
  schedule: DaySchedule[];
  isSavingHours: boolean;
  onApplyStandardSchedule: () => void;
  onToggleDayOpen: (index: number) => void;
  onSaveHoursOnly: () => void;
}

export const SettingsHoursSection: React.FC<Props> = ({
  styles,
  colors,
  language,
  activeBranch,
  hasConfiguredHours,
  schedule,
  isSavingHours,
  onApplyStandardSchedule,
  onToggleDayOpen,
  onSaveHoursOnly,
}) => (
  <>
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name="time-outline" size={20} color={colors.primary} />
        <View>
          <Text style={styles.sectionTitle}>
            {translate("restaurant.settingsHours.weeklyOpeningHours", language)}
          </Text>
          <Text style={styles.sectionSub}>
            {activeBranch
              ? translate("restaurant.settingsHours.scheduleForBranch", language, { v0: activeBranch.name, v1: activeBranch.address || 'Address not configured' })
              : translate("restaurant.settingsHours.selectABranchTo", language)}
          </Text>
        </View>
      </View>

      {!activeBranch ? (
        <View style={{ padding: Spacing.md, backgroundColor: colors.appBackground, borderRadius: Radii.md, alignItems: 'center' }}>
          <Ionicons name="information-circle-outline" size={24} color={colors.primary} style={{ marginBottom: 4 }} />
          <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textMuted, textAlign: 'center' }}>
            {translate("restaurant.settingsHours.pleaseSelectOrAdd", language)}
          </Text>
        </View>
      ) : !hasConfiguredHours && schedule.length === 0 ? (
        <View style={{ padding: Spacing.md, backgroundColor: colors.appBackground, borderRadius: Radii.md, alignItems: 'center' }}>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textMuted, textAlign: 'center', marginBottom: Spacing.sm }}>
            {translate("restaurant.settingsHours.noOperatingHoursAre", language)}
          </Text>
          <TouchableOpacity
            style={{ backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 8, borderRadius: Radii.md }}
            onPress={onApplyStandardSchedule}
          >
            <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: Typography.caption.fontSize }}>
              {translate("restaurant.settingsHours.setStandardHours", language)}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.scheduleList}>
          {schedule.map((item, idx) => (
            <View key={item.day} style={styles.dayRow}>
              <View style={styles.dayLeft}>
                <Switch
                  value={item.isOpen}
                  onValueChange={() => onToggleDayOpen(idx)}
                  trackColor={{ false: colors.border, true: colors.successSoft }}
                  thumbColor={item.isOpen ? colors.primary : colors.textMuted}
                />
                <Text style={[styles.dayText, !item.isOpen && styles.dayTextClosed]}>{item.day}</Text>
              </View>

              {item.isOpen ? (
                <View style={styles.hoursRow}>
                  <Text style={styles.hoursText}>
                    {item.openTime} — {item.closeTime}
                  </Text>
                </View>
              ) : (
                <View style={styles.closedPill}>
                  <Text style={styles.closedPillText}>{translate("portal.ui.closed")}</Text>
                </View>
              )}
            </View>
          ))}

          <TouchableOpacity
            style={[styles.saveHoursBtn, isSavingHours && { opacity: 0.7 }]}
            onPress={onSaveHoursOnly}
            disabled={isSavingHours}
          >
            {isSavingHours ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.onPrimary} />
            )}
            <Text style={styles.saveHoursBtnText}>
              {isSavingHours
                ? translate("restaurant.settingsHours.savingHours", language)
                : translate("restaurant.settingsHours.saveBranchOperatingHours", language)}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>

    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name="notifications-outline" size={20} color={colors.primary} />
        <View>
          <Text style={styles.sectionTitle}>
            {translate("restaurant.settingsHours.kitchenDispatchNotifications", language)}
          </Text>
          <Text style={styles.sectionSub}>
            {translate("restaurant.settingsHours.orderAlertsReservationsAnd", language)}
          </Text>
        </View>
      </View>
    </View>
  </>
);
