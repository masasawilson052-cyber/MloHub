import React from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { SoldOutDurationMode } from '../../../repositories/menuOperations.repository';

export interface SoldOutDurationSheetProps {
  visible: boolean;
  dishName: string;
  isCurrentlyAvailable: boolean;
  language: 'en' | 'sw';
  onSelectMode: (mode: SoldOutDurationMode) => void;
  onClose: () => void;
}

export const SoldOutDurationSheet: React.FC<SoldOutDurationSheetProps> = ({
  visible,
  dishName,
  isCurrentlyAvailable,
  language,
  onSelectMode,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const options: { mode: SoldOutDurationMode; labelKey: string; icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
    ...(!isCurrentlyAvailable
      ? [{ mode: 'AVAILABLE' as const, labelKey: 'portal.menu.markAvailable', icon: 'checkmark-circle-outline' as const, color: colors.success }]
      : []),
    { mode: 'ONE_HOUR', labelKey: 'portal.menu.soldOut1Hour', icon: 'time-outline', color: colors.warning },
    { mode: 'TODAY_ONLY', labelKey: 'portal.menu.soldOutTodayOnly', icon: 'sunny-outline', color: colors.primary },
    { mode: 'INDEFINITE', labelKey: 'portal.menu.soldOutIndefinite', icon: 'ban-outline', color: colors.danger },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {translate('portal.menu.soldOutDurationTitle', language)}
              </Text>
              <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={1}>
                {dishName}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={translate('portalCancel', language)}
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.list}>
            {options.map((opt) => (
              <TouchableOpacity
                key={opt.mode}
                style={[styles.optionBtn, { borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}
                onPress={() => onSelectMode(opt.mode)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Ionicons name={opt.icon} size={20} color={opt.color} />
                <Text style={[styles.optionText, { color: colors.textPrimary }]}>
                  {translate(opt.labelKey, language)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
    sheet: {
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      borderWidth: 1,
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    title: { fontSize: Typography.H3.fontSize, fontWeight: '800' },
    sub: { fontSize: Typography.bodySmall.fontSize, fontWeight: '600', marginTop: 2 },
    closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    list: { gap: Spacing.xs },
    optionBtn: {
      minHeight: 52,
      borderRadius: Radii.md,
      borderWidth: 1,
      paddingHorizontal: Spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    optionText: { fontSize: Typography.body.fontSize, fontWeight: '700' },
  });
