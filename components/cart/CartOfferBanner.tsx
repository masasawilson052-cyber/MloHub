import React, { useMemo } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { pickLocalized } from '../../i18n/translate';
import { CartOfferProgressBanner } from '../../utils/cartOfferProgress';
import { Icon, resolveIconName } from '../ui/Icon';

interface CartOfferBannerProps {
  promoCode: string;
  onChangePromoCode: (next: string) => void;
  onApplyPromoCode: () => void;
  banner: CartOfferProgressBanner | null;
}

export const CartOfferBanner: React.FC<CartOfferBannerProps> = ({
  promoCode,
  onChangePromoCode,
  onApplyPromoCode,
  banner,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const bannerBg =
    banner?.tone === 'success'
      ? colors.primarySoft
      : banner?.tone === 'warning'
      ? colors.warningSoft || colors.surfaceMuted
      : colors.surfaceMuted;

  const bannerFg =
    banner?.tone === 'success'
      ? colors.primary
      : banner?.tone === 'warning'
      ? colors.warning
      : colors.textPrimary;

  return (
    <View style={styles.wrap}>
      {banner ? (
        <View style={[styles.banner, { backgroundColor: bannerBg }]}>
          <Icon
            name={resolveIconName(String(banner.tone === 'success' ? 'checkmark-circle' : 'pricetag-outline'))}
            size={15}
            color={bannerFg}
          />
          <Text style={[styles.bannerText, { color: bannerFg }]}>{banner.text}</Text>
        </View>
      ) : null}

      <View style={styles.inputRow}>
        <TextInput
          value={promoCode}
          onChangeText={onChangePromoCode}
          autoCapitalize="characters"
          placeholder={pickLocalized(language, 'Promo code (optional)', 'Weka kodi ya ofa (hiari)')}
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              borderColor: colors.border,
              backgroundColor: colors.surface,
            },
          ]}
        />
        <TouchableOpacity
          onPress={onApplyPromoCode}
          activeOpacity={0.8}
          style={[styles.applyBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.applyText, { color: colors.onPrimary }]}>
            {pickLocalized(language, 'Apply', 'Tumia')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: Spacing.xs, marginBottom: Spacing.sm },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 7,
      borderRadius: Radii.sm,
    },
    bannerText: { ...Typography.caption, fontWeight: '700', flex: 1 },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    input: {
      ...Typography.bodySmall,
      flex: 1,
      height: 38,
      borderWidth: 1,
      borderRadius: Radii.sm,
      paddingHorizontal: Spacing.sm,
    },
    applyBtn: {
      height: 38,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    applyText: { ...Typography.labelLarge, fontWeight: '700' },
  });
