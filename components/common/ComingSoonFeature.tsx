import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { translate } from '../../i18n/translate';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Icon, resolveIconName } from '../ui/Icon';

export const ComingSoonFeature: React.FC<{ feature: 'custom_meals' | 'reservations' }> = ({ feature }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const lang = language === 'sw' ? 'sw' : 'en';
  const descKey = feature === 'custom_meals' ? 'pilot.comingSoonCustomMeals' : 'pilot.comingSoonReservations';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Icon
          name={resolveIconName(String(feature === 'custom_meals' ? 'restaurant-outline' : 'calendar-outline'))}
          size={44}
          color={colors.primary}
        />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate('pilot.comingSoonTitle', lang)}
        </Text>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>
          {translate(descKey, lang)}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.btn, { backgroundColor: colors.primary }]}
          onPress={() => router.replace('/(tabs)')}
        >
          <Text style={[styles.btnText, { color: colors.onPrimary }]}>
            {translate('pilot.backHome', lang)}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg },
  card: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: Radii.lg,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  desc: { fontSize: Typography.body.fontSize, textAlign: 'center', lineHeight: 22 },
  btn: {
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
  },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
});
