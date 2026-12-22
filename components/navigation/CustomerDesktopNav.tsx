import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { translate } from '../../i18n/translate';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { MloHubLogo } from '../brand/MloHubLogo';
import { DesktopNavActions } from './DesktopNavActions';
import { DesktopNavLinks } from './DesktopNavLinks';

export interface CustomerDesktopNavProps {
  onOpenCart?: () => void;
}

export const CustomerDesktopNav: React.FC<CustomerDesktopNavProps> = ({ onOpenCart }) => {
  const router = useRouter();
  const { language } = useLanguage();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const showLogoTagline = width >= 1180;

  return (
    <View
      style={[
        styles.outer,
        {
          backgroundColor: colors.card,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.inner}>
        <TouchableOpacity
          style={styles.logoBtn}
          onPress={() => router.push('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel={translate('common.ui.mlohub')}
        >
          <MloHubLogo variant="wordmark" height={28} />
          {showLogoTagline ? (
            <Text style={[styles.tagline, { color: colors.textMuted }]} numberOfLines={1}>
              {translate('common.ui.tanzaniaFoodMarketplace', language)}
            </Text>
          ) : null}
        </TouchableOpacity>

        <DesktopNavLinks />
        <DesktopNavActions onOpenCart={onOpenCart} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    height: 64,
    borderBottomWidth: 1,
    justifyContent: 'center',
    zIndex: 50,
  },
  inner: {
    maxWidth: 1280,
    width: '100%',
    height: '100%',
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  logoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  tagline: {
    ...Typography.caption,
  },
});
