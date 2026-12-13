import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { translate } from '../../i18n/translate';

export interface ProgressBarProps {
  currentStep: 1 | 2 | 3;
  language: 'en' | 'sw';
}

const STEP_TITLES = {
  1: { en: 'What would you like?', sw: 'Ungependa chakula gani?' },
  2: { en: 'When and where?', sw: 'Lini na wapi?' },
  3: { en: 'Budget and send', sw: 'Bajeti na tuma' },
};

export const ProgressBar: React.FC<ProgressBarProps> = ({ currentStep, language }) => {
  const { colors } = useTheme();
  const progressPercent = (currentStep / 3) * 100;
  const title = STEP_TITLES[currentStep][language];

  return (
    <View style={styles.container}>
      <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View
          style={[
            styles.fill,
            { width: `${progressPercent}%`, backgroundColor: colors.primary },
          ]}
        />
      </View>
      <View style={styles.labelRow}>
        <Text style={[styles.stepBadge, { color: colors.primary }]}>
          {translate("customer.progress.stepOf3", language, { v0: currentStep })}
        </Text>
        <Text style={[styles.stepTitle, { color: colors.text }]}>{title}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: Spacing.lg,
  },
  track: {
    height: 6,
    borderRadius: Radii.full,
    overflow: 'hidden',
    marginBottom: Spacing.sm,
  },
  fill: {
    height: '100%',
    borderRadius: Radii.full,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepBadge: {
    ...Typography.labelSmall,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  stepTitle: {
    ...Typography.bodySemiBold,
    fontWeight: '700',
  },
});
