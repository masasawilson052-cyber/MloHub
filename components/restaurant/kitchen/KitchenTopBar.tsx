import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Switch, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantBranch } from '../../../types/domain';
import { getActiveBusyDelayMinutes, getBusyRemainingMinutes } from '../../../utils/kitchenTimers';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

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
                backgroundColor: activeDelay === 10 ? colors.warning : colors.surfaceInteractive,
                borderColor: activeDelay === 10 ? colors.warning : colors.border,
              },
            ]}
            onPress={() => (activeDelay === 10 ? onDisableBusy() : onSetBusyDelay(10))}
            disabled={busyUpdating || !branch}
            accessibilityRole="button"
            accessibilityLabel={translate("restaurant.kitchenTop.busy10", isSw ? 'sw' : 'en')}
            testID="kitchen-busy-10"
          >
            <Ionicons
              name="speedometer-outline"
              size={18}
              color={activeDelay === 10 ? colors.textPrimary : colors.textPrimary}
            />
            <Text
              style={[
                styles.busyBtnText,
                { color: activeDelay === 10 ? colors.textPrimary : colors.textPrimary },
              ]}
            >
              {translate("restaurant.kitchenTop.busy10", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.busyBtn,
              {
                backgroundColor: activeDelay === 20 ? colors.warning : colors.surfaceInteractive,
                borderColor: activeDelay === 20 ? colors.warning : colors.border,
              },
            ]}
            onPress={() => (activeDelay === 20 ? onDisableBusy() : onSetBusyDelay(20))}
            disabled={busyUpdating || !branch}
            accessibilityRole="button"
            accessibilityLabel={translate("restaurant.kitchenTop.busy20", isSw ? 'sw' : 'en')}
            testID="kitchen-busy-20"
          >
            <Ionicons
              name="flame-outline"
              size={18}
              color={activeDelay === 20 ? colors.textPrimary : colors.textPrimary}
            />
            <Text
              style={[
                styles.busyBtnText,
                { color: activeDelay === 20 ? colors.textPrimary : colors.textPrimary },
              ]}
            >
              {translate("restaurant.kitchenTop.busy20", isSw ? 'sw' : 'en')}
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
              accessibilityLabel={translate("restaurant.kitchenSoldOut.soldOutToday", isSw ? 'sw' : 'en')}
              testID="kitchen-sold-out-today-btn"
            >
              <Ionicons name="ban-outline" size={18} color={colors.danger} />
              <Text style={[styles.busyBtnText, { color: colors.danger }]}>
                {translate("restaurant.kitchenSoldOut.soldOutToday", isSw ? 'sw' : 'en')}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.rightControls}>
          <View style={styles.switchRow}>
            <Ionicons name="print-outline" size={18} color={colors.textSecondary} />
            <Text style={[styles.switchLabel, { color: colors.textPrimary }]}>
              {translate("restaurant.kitchenTop.autoPrintNewOrders", isSw ? 'sw' : 'en')}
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
            accessibilityLabel={translate("restaurant.kitchenTop.fullScreen", isSw ? 'sw' : 'en')}
            testID="kitchen-fullscreen-button"
          >
            <Ionicons
              name={isFullscreen ? 'contract-outline' : 'expand-outline'}
              size={20}
              color={isFullscreen ? colors.white : colors.textPrimary}
            />
            <Text
              style={[
                styles.fsBtnText,
                { color: isFullscreen ? colors.white : colors.textPrimary },
              ]}
            >
              {isFullscreen
                ? translate("restaurant.kitchenTop.exitFullScreen", isSw ? 'sw' : 'en')
                : translate("restaurant.kitchenTop.fullScreen", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {isBusy && (
        <View style={styles.yellowBar} accessibilityRole="alert" testID="kitchen-busy-banner">
          <View style={styles.yellowLeft}>
            <Ionicons name="warning" size={20} color={colors.textPrimary} />
            <Text style={styles.yellowText}>
              {translate("restaurant.kitchenTop.busyModeMin", isSw ? 'sw' : 'en', { v0: activeDelay, v1: remainingMin > 0 ? ` • inazima baada ya dak ${remainingMin}` : '', v2: remainingMin > 0 ? ` • auto-off in ${remainingMin}m` : '' })}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.yellowOffBtn}
            onPress={onDisableBusy}
            disabled={busyUpdating}
            accessibilityRole="button"
            testID="kitchen-busy-off"
          >
            <Text style={styles.yellowOffText}>{translate("restaurant.kitchenTop.turnOff", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {Platform.OS === 'web' && autoPrintEnabled && (
        <Text style={[styles.webPrintHint, { color: colors.textMuted }]}>
          {translate("restaurant.kitchenTop.inANormalBrowser", isSw ? 'sw' : 'en')}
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
    fontSize: Typography.body.fontSize,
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
    fontSize: Typography.bodySmall.fontSize,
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
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  yellowBar: {
    backgroundColor: Colors.borderLight,
    borderBottomWidth: 2,
    borderBottomColor: Colors.warning,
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
    color: Colors.textPrimary,
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    flex: 1,
  },
  yellowOffBtn: {
    backgroundColor: Colors.textPrimary,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  yellowOffText: {
    color: Colors.white,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  webPrintHint: {
    fontSize: Typography.caption.fontSize,
    paddingHorizontal: Spacing.md,
  },
});
