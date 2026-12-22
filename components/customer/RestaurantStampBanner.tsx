import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { LoyaltyRepository, CustomerStampCardState } from '../../repositories/loyalty.repository';
import { Icon, resolveIconName } from '../ui/Icon';

interface RestaurantStampBannerProps {
  restaurantId: string;
}

export const RestaurantStampBanner: React.FC<RestaurantStampBannerProps> = ({ restaurantId }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [card, setCard] = useState<CustomerStampCardState | null>(null);

  useEffect(() => {
    let active = true;
    void LoyaltyRepository.getMyStampCard(restaurantId).then((res) => {
      if (active) setCard(res);
    });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  if (!card) return null;

  const progressText = t('loyaltyStampProgress')
    .replace('{count}', String(card.stamps_count))
    .replace('{target}', String(card.target_stamps));

  const detailText = card.reward_available
    ? t('loyaltyStampRewardReady').replace('{pct}', String(card.discount_percent))
    : t('loyaltyStampRewardHint')
        .replace('{target}', String(card.target_stamps))
        .replace('{pct}', String(card.discount_percent));

  return (
    <View style={styles.banner}>
      <View style={styles.iconCircle}>
        <Icon
          name={resolveIconName(String(card.reward_available ? 'gift' : 'ribbon-outline'))}
          size={18}
          color={colors.primary}
        />
      </View>
      <View style={styles.textCol}>
        <Text style={styles.title}>{progressText}</Text>
        <Text style={styles.subtitle}>{detailText}</Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginHorizontal: Spacing.md,
      marginTop: Spacing.sm,
      padding: Spacing.sm,
      backgroundColor: colors.primarySoft,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    iconCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textCol: { flex: 1 },
    title: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
  });
