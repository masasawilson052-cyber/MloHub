import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage, type Language } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { type ThemeMode } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { SegmentedControl } from '../ui/SegmentedControl';
import { createAppPreferencesHandlers } from './appPreferencesHandlers';

export { createAppPreferencesHandlers };

export const AppPreferencesSection: React.FC = () => {
  const { language, setLanguage, t } = useLanguage();
  const { mode, setMode, colors } = useTheme();
  const handlers = createAppPreferencesHandlers({ setLanguage, setMode });

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.row}>
        <View style={styles.rowHeader}>
          <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}>
            <Icon name="globe" size={18} color={colors.primary} />
          </View>
          <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
            {t('profileLanguageLabel')}
          </Text>
        </View>
        <SegmentedControl<Language>
          options={[
            { value: 'en', label: t('profileLangEnglish') },
            { value: 'sw', label: t('profileLangSwahili') },
          ]}
          selectedValue={language}
          onValueChange={handlers.onSelectLanguage}
        />
      </View>

      <View style={[styles.divider, { backgroundColor: colors.divider }]} />

      <View style={styles.row}>
        <View style={styles.rowHeader}>
          <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}>
            <Icon name="sun" size={18} color={colors.primary} />
          </View>
          <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
            {t('profileAppearanceLabel')}
          </Text>
        </View>
        <SegmentedControl<ThemeMode>
          options={[
            { value: 'LIGHT', label: t('profileThemeLight') },
            { value: 'DARK', label: t('profileThemeDark') },
            { value: 'SYSTEM', label: t('profileThemeAuto') },
          ]}
          selectedValue={mode}
          onValueChange={handlers.onSelectAppearance}
        />
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: Spacing.md,
  },
  row: {
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.sm,
  },
});
