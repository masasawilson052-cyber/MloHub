import { FontFamilies } from '../theme/fonts';
import { useThemedStyles } from '../hooks/useThemedStyles';
import { Typography } from '../theme/typography';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Colors, Spacing, Radii, Shadows } from '../constants/theme';
import { useLanguage } from '../context/LanguageContext';

import { useTheme } from '../context/ThemeContext';
import { ThemeColors, lightColors } from '../theme/palettes';

interface CustomMealBannerProps {
  onStartRequest: () => void;
}

export const CustomMealBanner: React.FC<CustomMealBannerProps> = ({ onStartRequest }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useLanguage();

  return (
    <View style={styles.banner}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{t('customBadge')}</Text>
      </View>

      <Text style={styles.heading}>{t('customBannerHeading')}</Text>
      <Text style={styles.subheading}>{t('customBannerSub')}</Text>

      {/* 3 Step Flow */}
      <View style={styles.stepContainer}>
        <View style={styles.stepItem}>
          <View style={styles.stepNum}>
            <Text style={styles.stepNumText}>1</Text>
          </View>
          <Text style={styles.stepLabel}>{t('step1')}</Text>
        </View>

        <Text style={styles.stepArrow}>→</Text>

        <View style={styles.stepItem}>
          <View style={styles.stepNum}>
            <Text style={styles.stepNumText}>2</Text>
          </View>
          <Text style={styles.stepLabel}>{t('step2')}</Text>
        </View>

        <Text style={styles.stepArrow}>→</Text>

        <View style={styles.stepItem}>
          <View style={styles.stepNum}>
            <Text style={styles.stepNumText}>3</Text>
          </View>
          <Text style={styles.stepLabel}>{t('step3')}</Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.ctaButton}
        onPress={onStartRequest}
        activeOpacity={0.85}
      >
        <Text style={styles.ctaText}>{t('startCustomRequest')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  banner: {
    backgroundColor: colors.primaryDark,
    borderRadius: Radii.xxl,
    padding: Spacing.xl,
    marginVertical: Spacing.lg,
    ...Shadows.lg,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(223, 242, 185, 0.2)',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: 'rgba(223, 242, 185, 0.3)',
    marginBottom: Spacing.sm,
  },
  badgeText: {
    color: colors.lime,
    fontSize: Typography.caption.fontSize,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  heading: {
    fontSize: Typography.title.fontSize,
    fontWeight: '800',
    color: colors.onPrimary,
    fontFamily: FontFamilies.bold,
    marginBottom: Spacing.xs,
  },
  subheading: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.border,
    lineHeight: 18,
    marginBottom: Spacing.lg,
  },
  stepContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: Radii.xl,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepNum: {
    width: 24,
    height: 24,
    borderRadius: Radii.full,
    backgroundColor: colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: {
    color: colors.primary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '900',
  },
  stepLabel: {
    color: colors.onPrimary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  stepArrow: {
    color: colors.lime,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: 'bold',
  },
  ctaButton: {
    backgroundColor: colors.warningSoft,
    paddingVertical: 14,
    borderRadius: Radii.xl,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.md,
  },
  ctaText: {
    color: colors.primary,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '900',
  },
});
