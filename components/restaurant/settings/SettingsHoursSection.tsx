import React from 'react';
import { View, Text, TouchableOpacity, Switch, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { ThemeColors } from '../../../theme/palettes';
import { SettingsStyles } from './settingsStyles';
import { DaySchedule } from '../RestaurantSettings';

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
            {language === 'sw' ? 'Masaa ya Kazi ya Kila Wiki' : 'Weekly Opening Hours'}
          </Text>
          <Text style={styles.sectionSub}>
            {activeBranch
              ? language === 'sw'
                ? `Ratiba ya tawi: ${activeBranch.name} (${activeBranch.address || 'Address not configured'})`
                : `Schedule for branch: ${activeBranch.name} (${activeBranch.address || 'Address not configured'})`
              : language === 'sw'
              ? 'Chagua tawi ili kusanidi masaa'
              : 'Select a branch to configure hours'}
          </Text>
        </View>
      </View>

      {!activeBranch ? (
        <View style={{ padding: Spacing.md, backgroundColor: colors.appBackground, borderRadius: Radii.md, alignItems: 'center' }}>
          <Ionicons name="information-circle-outline" size={24} color={colors.primary} style={{ marginBottom: 4 }} />
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
            {language === 'sw'
              ? 'Tafadhali chagua au sajili tawi hapo juu ili kusanidi ratiba ya masaa ya kazi.'
              : 'Please select or add an operating branch above to configure working hours.'}
          </Text>
        </View>
      ) : !hasConfiguredHours && schedule.length === 0 ? (
        <View style={{ padding: Spacing.md, backgroundColor: colors.appBackground, borderRadius: Radii.md, alignItems: 'center' }}>
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center', marginBottom: Spacing.sm }}>
            {language === 'sw'
              ? 'Hakuna masaa ya kazi yaliyowekwa kwenye hifadhidata kwa tawi hili.'
              : 'No operating hours are currently configured for this branch.'}
          </Text>
          <TouchableOpacity
            style={{ backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 8, borderRadius: Radii.md }}
            onPress={onApplyStandardSchedule}
          >
            <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 12 }}>
              {language === 'sw' ? 'Weka Ratiba ya Kawaida' : 'Set Standard Hours'}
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
                  trackColor={{ false: colors.border, true: '#BBF7D0' }}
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
                  <Text style={styles.closedPillText}>Closed</Text>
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
                ? language === 'sw'
                  ? 'Inahifadhi Masaa...'
                  : 'Saving Hours...'
                : language === 'sw'
                ? 'Hifadhi Masaa ya Kazi ya Tawi'
                : 'Save Branch Operating Hours'}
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
            {language === 'sw' ? 'Arifa za Jikoni na Uendeshaji' : 'Kitchen & Dispatch Notifications'}
          </Text>
          <Text style={styles.sectionSub}>
            {language === 'sw'
              ? 'Arifa za maagizo mapya na nafasi za meza zinasimamiwa na dashibodi ya uendeshaji ya MloHub.'
              : 'Order alerts, reservations, and updates are monitored in real time via the MloHub kitchen operations portal.'}
          </Text>
        </View>
      </View>
    </View>
  </>
);
