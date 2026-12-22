import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { CartItem } from '../../services/cart/cartCore';
import { CartChangeEntry, summarizeCartChanges } from '../../services/cart/cartChanges';
import { Icon } from '../ui';

export interface CartChangedNoticeProps {
  changes: CartChangeEntry[];
  removedItems: CartItem[];
  onDismiss: () => void;
}

export const CartChangedNotice: React.FC<CartChangedNoticeProps> = ({
  changes,
  removedItems,
  onDismiss,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (changes.length === 0 && removedItems.length === 0) return null;

  const lines = summarizeCartChanges(changes, language, t);

  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <Icon name="warning" size={16} color={colors.warning} />
          <Text style={styles.title}>{t('cartChangedTitle')}</Text>
        </View>
        <TouchableOpacity onPress={onDismiss} accessibilityRole="button" accessibilityLabel={t('cartChangedDismiss')}>
          <Text style={styles.dismissText}>{t('cartChangedDismiss')}</Text>
        </TouchableOpacity>
      </View>

      {lines.map((line, idx) => (
        <Text key={`chg-${idx}`} style={styles.lineText}>
          {line}
        </Text>
      ))}

      {removedItems.map((item) => {
        const name = language === 'sw' && item.dishNameSwahili ? item.dishNameSwahili : item.dishName;
        return (
          <View key={item.cartLineId || item.dishId} style={styles.removedRow}>
            <Text style={styles.removedName} numberOfLines={1}>
              {name} ×{item.quantity}
            </Text>
            <Text style={styles.removedTag}>{t('cartChangedRemovedTag')}</Text>
          </View>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.warning,
      padding: Spacing.md,
      marginBottom: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    titleWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { ...Typography.bodySemiBold, color: colors.textPrimary },
    dismissText: { ...Typography.labelLarge, color: colors.primary },
    lineText: { ...Typography.bodySmall, color: colors.textPrimary, marginTop: 2 },
    removedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.xs,
      paddingTop: Spacing.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.divider,
      opacity: 0.65,
    },
    removedName: { ...Typography.bodySmall, color: colors.textMuted, textDecorationLine: 'line-through', flex: 1 },
    removedTag: { ...Typography.caption, color: colors.textMuted, fontWeight: '700' },
  });
