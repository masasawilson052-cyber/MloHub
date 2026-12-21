import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { assertIntegerTzs, formatStrictTzs, formatTzs } from '../../utils/formatters';

export { assertIntegerTzs, formatStrictTzs };

export interface PriceProps {
  amountTzs: number;
  size?: 'sm' | 'md' | 'lg' | 'display';
  color?: string;
  originalPriceTzs?: number;
  style?: any;
  prefix?: string;
  suffix?: string;
}

export const Price: React.FC<PriceProps> = ({
  amountTzs,
  size = 'md',
  color,
  originalPriceTzs,
  style,
  prefix,
  suffix,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const getTypographyStyle = () => {
    switch (size) {
      case 'sm':
        return Typography.PriceSmall;
      case 'lg':
        return Typography.PriceLarge;
      case 'display':
        return {
          ...Typography.PriceLarge,
          fontSize: Typography.display.fontSize,
          lineHeight: 34,
        };
      case 'md':
      default:
        return Typography.PriceMedium;
    }
  };

  const safeAmount = Number.isFinite(amountTzs) ? Math.round(amountTzs) : 0;
  const formatted = formatTzs(safeAmount);
  const formattedOriginal =
    originalPriceTzs !== undefined && Number.isFinite(originalPriceTzs)
      ? formatTzs(Math.round(originalPriceTzs))
      : null;

  return (
    <View style={styles.container}>
      <Text
        style={[
          getTypographyStyle(),
          styles.tabular,
          color ? { color } : { color: colors.textPrimary },
          style,
        ]}
      >
        {prefix ? `${prefix} ` : ''}
        {formatted}
        {suffix ? ` ${suffix}` : ''}
      </Text>
      {formattedOriginal && originalPriceTzs && originalPriceTzs > safeAmount ? (
        <Text style={[styles.strikethrough, styles.tabular]}>{formattedOriginal}</Text>
      ) : null}
    </View>
  );
};

export const PriceText = Price;

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 6,
    },
    tabular: {
      fontVariant: ['tabular-nums'],
    },
    strikethrough: {
      ...Typography.bodySmall,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
    },
  });
