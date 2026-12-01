import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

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
                {isSw ? 'Anza zamu ya jikoni' : 'Start your kitchen shift'}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {isSw
                  ? 'Bonyeza kitufe hapa chini ili kuwasha sauti kubwa ya maagizo mapya na kuweka skrini wazi wakati wote wa zamu.'
                  : 'Tap the button below to unlock loud new-order alerts, voice announcements, and keep the screen awake during your shift.'}
              </Text>

              <View style={[styles.checklist, { backgroundColor: colors.surfaceMuted }]}>
                <View style={styles.checkRow}>
                  <Ionicons name="volume-high-outline" size={18} color={colors.primary} />
                  <Text style={[styles.checkText, { color: colors.textPrimary }]}>
                    {isSw ? 'Kengele na sauti kila sekunde 10 kwa agizo jipya' : 'Chime and voice every 10s until opened'}
                  </Text>
                </View>
                <View style={styles.checkRow}>
                  <Ionicons name="sunny-outline" size={18} color={colors.primary} />
                  <Text style={[styles.checkText, { color: colors.textPrimary }]}>
                    {isSw ? 'Skrini inabaki wazi ili usikose agizo' : 'Screen stays awake so orders are never missed'}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                onPress={onStartShift}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={isSw ? 'Anza zamu' : 'Start shift'}
                testID="start-shift-button"
              >
                <Ionicons name="play-circle" size={24} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>{isSw ? 'Anza zamu' : 'Start shift'}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {isSw ? 'Unasikia sauti hii?' : 'Can you hear this?'}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {isSw
                  ? 'Tumepiga kengele ya majaribio. Hakikisha sauti ya kifaa iko juu na haijawekwa kwenye kimya.'
                  : 'We just played a test chime. Make sure your device volume is turned up and not on silent.'}
              </Text>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.success }]}
                onPress={onConfirmHeard}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={isSw ? 'Ndiyo, nasikia' : 'Yes, I heard it'}
                testID="confirm-shift-sound-button"
              >
                <Ionicons name="checkmark-circle" size={22} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {isSw ? 'Ndiyo, nasikia' : 'Yes, I heard it'}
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
                accessibilityLabel={isSw ? 'Jaribu sauti tena' : 'Test sound again'}
                testID="replay-test-sound-button"
              >
                <Ionicons name="refresh" size={18} color={colors.textPrimary} />
                <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                  {isSw ? 'Jaribu sauti tena' : 'Test sound again'}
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
    fontSize: 12.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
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
    fontSize: 13,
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
    color: '#FFFFFF',
    fontSize: 17,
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
    fontSize: 14,
    fontWeight: '700',
  },
});
