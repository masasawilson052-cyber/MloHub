import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Language, useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Typography } from '../../theme/typography';

export const FirstOpenLanguagePicker: React.FC = () => {
  const { needsLanguageChoice, language, confirmFirstOpenLanguage, t } = useLanguage();
  const { colors } = useTheme();
  const [selected, setSelected] = useState<Language>(language);

  useEffect(() => {
    setSelected(language);
  }, [language]);

  if (!needsLanguageChoice) return null;

  return (
    <Modal visible={needsLanguageChoice} animationType="fade" transparent={false} statusBarTranslucent>
      <SafeAreaView style={[styles.container, { backgroundColor: colors.appBackground }]}>
        <View style={styles.content}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}18` }]}>
            <Ionicons name="globe-outline" size={36} color={colors.primary} />
          </View>

          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('common.firstOpenLang.title')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {t('common.firstOpenLang.subtitle')}
          </Text>

          <View style={styles.cards}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSelected('sw')}
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: selected === 'sw' ? colors.primary : colors.border,
                },
                selected === 'sw' && { backgroundColor: `${colors.primary}10` },
              ]}
            >
              <View style={styles.cardText}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {t('common.firstOpenLang.swahiliTitle')}
                </Text>
                <Text style={[styles.cardDesc, { color: colors.textSecondary }]}>
                  {t('common.firstOpenLang.swahiliSubtitle')}
                </Text>
              </View>
              {selected === 'sw' && (
                <View style={[styles.checkBadge, { backgroundColor: colors.primary }]}>
                  <Ionicons name="checkmark" size={16} color={colors.onPrimary} />
                </View>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setSelected('en')}
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: selected === 'en' ? colors.primary : colors.border,
                },
                selected === 'en' && { backgroundColor: `${colors.primary}10` },
              ]}
            >
              <View style={styles.cardText}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  {t('common.firstOpenLang.englishTitle')}
                </Text>
                <Text style={[styles.cardDesc, { color: colors.textSecondary }]}>
                  {t('common.firstOpenLang.englishSubtitle')}
                </Text>
              </View>
              {selected === 'en' && (
                <View style={[styles.checkBadge, { backgroundColor: colors.primary }]}>
                  <Ionicons name="checkmark" size={16} color={colors.onPrimary} />
                </View>
              )}
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => confirmFirstOpenLanguage(selected)}
            style={[styles.continueBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.continueText, { color: colors.onPrimary }]}>
              {selected === 'sw'
                ? t('common.firstOpenLang.continueSw')
                : t('common.firstOpenLang.continueEn')}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  content: {
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    ...Typography.title,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    ...Typography.body,
    textAlign: 'center',
    marginBottom: 28,
  },
  cards: {
    width: '100%',
    gap: 12,
    marginBottom: 28,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderRadius: 16,
    borderWidth: 2,
  },
  cardText: {
    flex: 1,
    paddingRight: 12,
  },
  cardTitle: {
    ...Typography.body,
    fontWeight: '700',
    marginBottom: 2,
  },
  cardDesc: {
    ...Typography.caption,
  },
  checkBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueBtn: {
    width: '100%',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  continueText: {
    ...Typography.body,
    fontWeight: '700',
  },
});
