import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../hooks/useThemedStyles';
import { Typography } from '../theme/typography';
import React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, Switch } from 'react-native';
import { Language } from '../context/LanguageContext';
import { useSwahiliTimePreference } from '../hooks/useSwahiliTimePreference';
import { Colors, Spacing, Radii, Shadows } from '../constants/theme';

import { useTheme } from '../context/ThemeContext';
import { ThemeColors, lightColors } from '../theme/palettes';
import { translate } from '../i18n/translate';

interface LanguageModalProps {
  visible: boolean;
  currentLanguage: Language;
  onSelectLanguage: (lang: Language) => void;
  onClose: () => void;
}

export const LanguageModal: React.FC<LanguageModalProps> = ({
  visible,
  currentLanguage,
  onSelectLanguage,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { swahiliTimeEnabled, setSwahiliTimePreference } = useSwahiliTimePreference();
  const options: { id: Language; label: string; subLabel: string; code: string }[] = [
    { id: 'en', label: 'English', subLabel: 'Default International', code: 'EN' },
    { id: 'sw', label: 'Kiswahili', subLabel: 'Lugha ya Taifa (Tanzania)', code: 'SW' },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modalBox}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>
                {translate("customer.language.chooseLanguage", currentLanguage)}
              </Text>
              <Text style={styles.subtitle}>
                {translate("customer.language.selectYourPreferredLanguage", currentLanguage)}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.list}>
            {options.map((opt) => {
              const isSelected = currentLanguage === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.item, isSelected && styles.itemSelected]}
                  onPress={() => {
                    onSelectLanguage(opt.id);
                    onClose();
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.itemLeft}>
                    <Ionicons name="globe-outline" size={20} color={isSelected ? colors.primary : colors.textSecondary} />
                    <View>
                      <Text style={[styles.itemLabel, isSelected && styles.itemLabelSelected]}>
                        {opt.label}
                      </Text>
                      <Text style={[styles.itemSub, isSelected && styles.itemSubSelected]}>
                        {opt.subLabel}
                      </Text>
                    </View>
                  </View>
                  {isSelected && <Ionicons name="checkmark" size={18} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>

          {currentLanguage === 'sw' && (
            <View style={styles.swahiliTimeRow}>
              <View style={{ flex: 1, marginRight: Spacing.sm }}>
                <Text style={styles.swahiliTimeTitle}>
                  {translate('customer.language.swahiliTimeTitle', currentLanguage)}
                </Text>
                <Text style={styles.swahiliTimeSub}>
                  {translate('customer.language.swahiliTimeDesc', currentLanguage)}
                </Text>
              </View>
              <Switch
                value={swahiliTimeEnabled}
                onValueChange={(val) => void setSwahiliTimePreference(val)}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.white}
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalBox: {
    backgroundColor: colors.card,
    borderRadius: Radii.xxl,
    width: '100%',
    maxWidth: 380,
    padding: Spacing.xl,
    ...Shadows.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.md,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  closeText: {
    fontSize: Typography.body.fontSize,
    color: colors.textMuted,
    fontWeight: 'bold',
  },
  list: {
    marginTop: Spacing.sm,
    gap: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
    borderRadius: Radii.xl,
    backgroundColor: colors.appBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  flagIcon: {
    fontSize: Typography.title.fontSize,
  },
  itemLabel: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  itemLabelSelected: {
    color: colors.onPrimary,
  },
  itemSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 1,
  },
  itemSubSelected: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  checkIcon: {
    color: colors.onPrimary,
    fontWeight: '900',
    fontSize: Typography.body.fontSize,
  },
  swahiliTimeRow: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  swahiliTimeTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  swahiliTimeSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
