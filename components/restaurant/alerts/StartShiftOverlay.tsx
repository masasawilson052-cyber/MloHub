import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

export interface StartShiftOverlayProps {
  visible: boolean;
  restaurantName: string;
  branchName?: string;
  isConfirmingSound: boolean;
  language: 'en' | 'sw';
  onStartShift: () => void;
  onReplayTestSound: () => void;
  onConfirmHeard: () => void;
}

export const StartShiftOverlay: React.FC<StartShiftOverlayProps> = ({
  visible,
  restaurantName,
  branchName,
  isConfirmingSound,
  language,
  onStartShift,
  onReplayTestSound,
  onConfirmHeard,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
          accessibilityRole="alert"
        >
          <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}>
            <Ionicons
              name={isConfirmingSound ? 'volume-high' : 'notifications-outline'}
              size={38}
              color={colors.primary}
            />
          </View>

          <Text style={[styles.eyebrow, { color: colors.textMuted }]} numberOfLines={1}>
            {branchName ? `${restaurantName} • ${branchName}` : restaurantName}
          </Text>

          {!isConfirmingSound ? (
            <>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {translate("restaurant.startShiftOverlay.startYourKitchenShift", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {translate("restaurant.startShiftOverlay.tapTheButtonBelow", isSw ? 'sw' : 'en')}
              </Text>

              <View style={[styles.checklist, { backgroundColor: colors.surfaceMuted }]}>
                <View style={styles.checkRow}>
                  <Ionicons name="volume-high-outline" size={18} color={colors.primary} />
                  <Text style={[styles.checkText, { color: colors.textPrimary }]}>
                    {translate("restaurant.startShiftOverlay.chimeAndVoiceEvery", isSw ? 'sw' : 'en')}
                  </Text>
                </View>
                <View style={styles.checkRow}>
                  <Ionicons name="sunny-outline" size={18} color={colors.primary} />
                  <Text style={[styles.checkText, { color: colors.textPrimary }]}>
                    {translate("restaurant.startShiftOverlay.screenStaysAwakeSo", isSw ? 'sw' : 'en')}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                onPress={onStartShift}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={translate("restaurant.startShiftOverlay.startShift", isSw ? 'sw' : 'en')}
                testID="start-shift-button"
              >
                <Ionicons name="play-circle" size={24} color={colors.white} />
                <Text style={styles.primaryBtnText}>{translate("restaurant.startShiftOverlay.startShift", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {translate("restaurant.startShiftOverlay.canYouHearThis", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {translate("restaurant.startShiftOverlay.weJustPlayedA", isSw ? 'sw' : 'en')}
              </Text>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.success }]}
                onPress={onConfirmHeard}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={translate("restaurant.startShiftOverlay.yesIHeardIt", isSw ? 'sw' : 'en')}
                testID="confirm-shift-sound-button"
              >
                <Ionicons name="checkmark-circle" size={22} color={colors.white} />
                <Text style={styles.primaryBtnText}>
                  {translate("restaurant.startShiftOverlay.yesIHeardIt", isSw ? 'sw' : 'en')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
                ]}
                onPress={onReplayTestSound}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={translate("restaurant.startShiftOverlay.testSoundAgain", isSw ? 'sw' : 'en')}
                testID="replay-test-sound-button"
              >
                <Ionicons name="refresh" size={18} color={colors.textPrimary} />
                <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                  {translate("restaurant.startShiftOverlay.testSoundAgain", isSw ? 'sw' : 'en')}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    borderRadius: Radii.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  title: {
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: Typography.bodySmall.fontSize,
    lineHeight: 20,
    textAlign: 'center',
  },
  checklist: {
    width: '100%',
    borderRadius: Radii.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  checkText: {
    flex: 1,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
  },
  primaryBtn: {
    width: '100%',
    minHeight: 54,
    borderRadius: Radii.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
  },
  secondaryBtn: {
    width: '100%',
    minHeight: 44,
    borderRadius: Radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
  },
  secondaryBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
});
