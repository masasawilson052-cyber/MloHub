import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Switch, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantBranch } from '../../../types/domain';
import { getActiveBusyDelayMinutes, getBusyRemainingMinutes } from '../../../utils/kitchenTimers';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

export interface KitchenTopBarProps {
  branch?: RestaurantBranch | null;
  nowMs: number;
  language: 'en' | 'sw';
  busyUpdating: boolean;
  autoPrintEnabled: boolean;
  isFullscreen: boolean;
  onSetBusyDelay: (delayMinutes: 10 | 20) => void;
  onDisableBusy: () => void;
  onToggleAutoPrint: (next: boolean) => void;
  onToggleFullscreen: () => void;
  onOpenSoldOutToday?: () => void;
}

export const KitchenTopBar: React.FC<KitchenTopBarProps> = ({
  branch,
  nowMs,
  language,
  busyUpdating,
  autoPrintEnabled,
  isFullscreen,
  onSetBusyDelay,
  onDisableBusy,
  onToggleAutoPrint,
  onToggleFullscreen,
  onOpenSoldOutToday,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const activeDelay = getActiveBusyDelayMinutes(branch, nowMs);
  const remainingMin = getBusyRemainingMinutes(branch, nowMs);
  const isBusy = activeDelay > 0;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.busyGroup}>
          <TouchableOpacity
            style={[
              styles.busyBtn,
              {
                backgroundColor: activeDelay === 10 ? '#F59E0B' : colors.surfaceInteractive,
                borderColor: activeDelay === 10 ? '#D97706' : colors.border,
              },
            ]}
            onPress={() => (activeDelay === 10 ? onDisableBusy() : onSetBusyDelay(10))}
            disabled={busyUpdating || !branch}
            accessibilityRole="button"
            accessibilityLabel={isSw ? 'Msongamano +10' : 'Busy +10'}
            testID="kitchen-busy-10"
          >
            <Ionicons
              name="speedometer-outline"
              size={18}
              color={activeDelay === 10 ? '#111827' : colors.textPrimary}
            />
            <Text
              style={[
                styles.busyBtnText,
                { color: activeDelay === 10 ? '#111827' : colors.textPrimary },
              ]}
            >
              {isSw ? 'Msongamano +10' : 'Busy +10'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.busyBtn,
              {
                backgroundColor: activeDelay === 20 ? '#F59E0B' : colors.surfaceInteractive,
                borderColor: activeDelay === 20 ? '#D97706' : colors.border,
              },
            ]}
            onPress={() => (activeDelay === 20 ? onDisableBusy() : onSetBusyDelay(20))}
            disabled={busyUpdating || !branch}
            accessibilityRole="button"
            accessibilityLabel={isSw ? 'Msongamano +20' : 'Busy +20'}
            testID="kitchen-busy-20"
          >
            <Ionicons
              name="flame-outline"
              size={18}
              color={activeDelay === 20 ? '#111827' : colors.textPrimary}
            />
            <Text
              style={[
                styles.busyBtnText,
                { color: activeDelay === 20 ? '#111827' : colors.textPrimary },
              ]}
            >
              {isSw ? 'Msongamano +20' : 'Busy +20'}
            </Text>
          </TouchableOpacity>
          {onOpenSoldOutToday && (
            <TouchableOpacity
              style={[
                styles.busyBtn,
                {
                  backgroundColor: colors.dangerSoft,
                  borderColor: colors.danger,
                },
              ]}
              onPress={onOpenSoldOutToday}
              disabled={!branch}
              accessibilityRole="button"
              accessibilityLabel={isSw ? 'Vimeisha leo' : 'Sold out today'}
              testID="kitchen-sold-out-today-btn"
            >
              <Ionicons name="ban-outline" size={18} color={colors.danger} />
              <Text style={[styles.busyBtnText, { color: colors.danger }]}>
                {isSw ? 'Vimeisha leo' : 'Sold out today'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.rightControls}>
          <View style={styles.switchRow}>
            <Ionicons name="print-outline" size={18} color={colors.textSecondary} />
            <Text style={[styles.switchLabel, { color: colors.textPrimary }]}>
              {isSw ? 'Chapisha kiotomatiki' : 'Auto-print new orders'}
            </Text>
            <Switch
              value={autoPrintEnabled}
              onValueChange={onToggleAutoPrint}
              trackColor={{ false: colors.border, true: colors.primary }}
              testID="kitchen-autoprint-switch"
            />
          </View>

          <TouchableOpacity
            style={[
              styles.fsBtn,
              {
                backgroundColor: isFullscreen ? colors.primary : colors.surfaceInteractive,
                borderColor: isFullscreen ? colors.primary : colors.border,
              },
            ]}
            onPress={onToggleFullscreen}
            accessibilityRole="button"
            accessibilityLabel={isSw ? 'Skrini nzima' : 'Full screen'}
            testID="kitchen-fullscreen-button"
          >
            <Ionicons
              name={isFullscreen ? 'contract-outline' : 'expand-outline'}
              size={20}
              color={isFullscreen ? '#FFFFFF' : colors.textPrimary}
            />
            <Text
              style={[
                styles.fsBtnText,
                { color: isFullscreen ? '#FFFFFF' : colors.textPrimary },
              ]}
            >
              {isFullscreen
                ? isSw
                  ? 'Ondoka skrini nzima'
                  : 'Exit full screen'
                : isSw
                ? 'Skrini nzima'
                : 'Full screen'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {isBusy && (
        <View style={styles.yellowBar} accessibilityRole="alert" testID="kitchen-busy-banner">
          <View style={styles.yellowLeft}>
            <Ionicons name="warning" size={20} color="#78350F" />
            <Text style={styles.yellowText}>
              {isSw
                ? `Hali ya msongamano (+${activeDelay} dak)${remainingMin > 0 ? ` • inazima baada ya dak ${remainingMin}` : ''}`
                : `Busy mode (+${activeDelay} min)${remainingMin > 0 ? ` • auto-off in ${remainingMin}m` : ''}`}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.yellowOffBtn}
            onPress={onDisableBusy}
            disabled={busyUpdating}
            accessibilityRole="button"
            testID="kitchen-busy-off"
          >
            <Text style={styles.yellowOffText}>{isSw ? 'Zima' : 'Turn off'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {Platform.OS === 'web' && autoPrintEnabled && (
        <Text style={[styles.webPrintHint, { color: colors.textMuted }]}>
          {isSw
            ? 'Kwenye kivinjari, chapisho hufungua dirisha la print. Kwa chapisho la moja kwa moja bila dirisha, tumia Chrome kiosk-printing (tazama docs/kitchen-printing.md).'
            : 'In a normal browser, auto-print opens the print dialog for each new order. For silent printing, use Chrome kiosk-printing mode.'}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    gap: 6,
  },
  bar: {
    borderBottomWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  busyGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  busyBtn: {
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: Radii.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  busyBtnText: {
    fontSize: 15,
    fontWeight: '800',
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flexWrap: 'wrap',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  fsBtn: {
    minHeight: 56,
    paddingHorizontal: 14,
    borderRadius: Radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fsBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  yellowBar: {
    backgroundColor: '#FEF08A',
    borderBottomWidth: 2,
    borderBottomColor: '#EAB308',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  yellowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  yellowText: {
    color: '#78350F',
    fontSize: 15,
    fontWeight: '800',
    flex: 1,
  },
  yellowOffBtn: {
    backgroundColor: '#78350F',
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  yellowOffText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  webPrintHint: {
    fontSize: 11.5,
    paddingHorizontal: Spacing.md,
  },
});
