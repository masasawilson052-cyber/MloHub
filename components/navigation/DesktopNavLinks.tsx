import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { BrandTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export const DesktopNavLinks: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useLanguage();
  const { colors } = useTheme();

  const items = [
    { label: t('tabHomeLabel'), path: '/(tabs)' },
    { label: t('tabSearchLabel'), path: '/(tabs)/explore' },
    { label: t('tabOrders'), path: '/(tabs)/orders' },
  ];

  const isActive = (itemPath: string) => {
    if (itemPath === '/(tabs)') {
      return pathname === '/' || pathname === '/(tabs)' || pathname === '';
    }
    return pathname.startsWith(itemPath);
  };

  return (
    <View style={styles.row} accessibilityRole="tablist">
      {items.map((item) => {
        const active = isActive(item.path);
        return (
          <Pressable
            key={item.path}
            onPress={() => router.push(item.path as any)}
            style={styles.linkBtn}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Text
              style={[
                styles.linkText,
                { color: active ? colors.textPrimary : colors.textMuted },
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
            {active ? (
              <View style={[styles.underline, { backgroundColor: BrandTokens.orange600 }]} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    height: '100%',
  },
  linkBtn: {
    height: '100%',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
    position: 'relative',
  },
  linkText: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  underline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
  },
});
