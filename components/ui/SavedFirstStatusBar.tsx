import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface SavedFirstStatusBarProps {
  isRefreshing: boolean;
  savedAt: number | null;
}

export function formatSavedClock(savedAt: number): string {
  const d = new Date(savedAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const SavedFirstStatusBar: React.FC<SavedFirstStatusBarProps> = ({
  isRefreshing,
  savedAt,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  if (!isRefreshing || savedAt == null) return null;

  return (
    <View style={styles.row} testID="saved-first-updating">
      <Text style={[styles.text, { color: colors.textTertiary }]}>
        {t('updatingSaved', { time: formatSavedClock(savedAt) })}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
  },
  text: {
    ...Typography.caption,
  },
});
