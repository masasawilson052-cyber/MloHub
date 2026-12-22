import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatEtaRange } from '../../utils/arrivalWindow';
import { formatTzs } from '../../utils/formatters';

export interface RestaurantCompactTopBarProps {
  visible: boolean;
  name: string;
  etaMin: number;
  etaMax: number;
  deliveryFeeFromTzs: number | null;
  isFavorite: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
}

export const RestaurantCompactTopBar: React.FC<RestaurantCompactTopBarProps> = ({
  visible,
  name,
  etaMin,
  etaMax,
  deliveryFeeFromTzs,
  isFavorite,
  onBack,
  onToggleFavorite,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!visible) return null;

  const lang = language === 'sw' ? 'sw' : 'en';
  const etaStr = formatEtaRange(etaMin, etaMax, lang);
  const feeStr =
    deliveryFeeFromTzs === 0
      ? t('homeFreeDelivery')
      : deliveryFeeFromTzs != null
        ? t('homeDeliveryFee').replace('{fee}', formatTzs(deliveryFeeFromTzs))
        : null;

  return (
    <View style={styles.bar}>
      <TouchableOpacity style={styles.btn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('restPageBack')}>
        <Icon name="back" size={20} color={colors.textPrimary} />
      </TouchableOpacity>
      <View style={styles.center}>
        <Text style={styles.title} numberOfLines={1}>{name}</Text>
        <Text style={styles.sub} numberOfLines={1}>
          {feeStr ? `${etaStr} · ${feeStr}` : etaStr}
        </Text>
      </View>
      <TouchableOpacity style={styles.btn} onPress={onToggleFavorite} accessibilityRole="button" accessibilityLabel={name}>
        <Icon name={isFavorite ? 'heartFilled' : 'heart'} size={20} color={isFavorite ? colors.primary : colors.textPrimary} />
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      backgroundColor: colors.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: Spacing.xs,
    },
    btn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    center: { flex: 1, minWidth: 0 },
    title: { ...Typography.title, color: colors.textPrimary, fontWeight: '800' },
    sub: { ...Typography.caption, color: colors.textSecondary },
  });
