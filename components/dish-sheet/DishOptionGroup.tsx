import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { Icon } from '../ui';
import { MenuModifierGroup } from '../../types/domain';
import { getGroupMax, getGroupMin, isSingleSelectGroup, isSizeGroup, toggleDishOption } from './dishSelection';

export interface DishOptionGroupProps {
  group: MenuModifierGroup;
  basePriceTzs: number;
  selectedIds: string[];
  highlighted?: boolean;
  onChange: (_groupId: string, _nextSelected: string[]) => void;
  onLayoutY?: (_groupId: string, _y: number) => void;
}

export const DishOptionGroup: React.FC<DishOptionGroupProps> = ({
  group,
  basePriceTzs,
  selectedIds,
  highlighted = false,
  onChange,
  onLayoutY,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [maxWarning, setMaxWarning] = useState(false);
  const shakeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setMaxWarning(false);
  }, [selectedIds.length, group.id]);

  const single = isSingleSelectGroup(group);
  const sizeGroup = isSizeGroup(group);
  const required = group.isRequired || getGroupMin(group) > 0;
  const maxAllowed = Math.max(1, getGroupMax(group));

  const triggerShake = () => {
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -6, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 6, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -4, duration: 40, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 40, useNativeDriver: true }),
    ]).start();
  };

  const handlePressOption = (optionId: string) => {
    const res = toggleDishOption(group, selectedIds, optionId);
    if (res.maxExceeded) {
      setMaxWarning(true);
      triggerShake();
      return;
    }
    setMaxWarning(false);
    onChange(group.id, res.nextSelected);
  };

  const subtitle = single
    ? t('dishChooseOne')
    : t('dishChooseUpTo', { max: maxAllowed });

  return (
    <Animated.View
      style={[styles.group, { transform: [{ translateX: shakeX }] }]}
      onLayout={(e) => onLayoutY?.(group.id, e.nativeEvent.layout.y)}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.groupTitle}>{group.name}</Text>
          <Text style={styles.groupSub}>{subtitle}</Text>
        </View>
        <View style={[styles.badge, required ? (highlighted ? styles.badgeReqError : styles.badgeReq) : styles.badgeOpt]}>
          <Text style={[styles.badgeText, required ? (highlighted ? styles.badgeReqErrorText : styles.badgeReqText) : styles.badgeOptText]}>
            {required ? t('dishRequiredBadge') : t('dishOptionalBadge')}
          </Text>
        </View>
      </View>

      {maxWarning ? (
        <Text style={styles.maxWarn} accessibilityLiveRegion="polite">
          {t('dishMaxReached', { max: maxAllowed })}
        </Text>
      ) : null}

      {(group.options || []).map((opt) => {
        const available = opt.isAvailable !== false;
        const checked = selectedIds.includes(opt.id);
        const delta = Math.round(Number(opt.priceDeltaTzs) || 0);
        const priceLabel = sizeGroup
          ? formatMoney(Math.max(0, Math.round(basePriceTzs) + delta))
          : delta > 0
            ? `+ ${formatMoney(delta)}`
            : delta < 0
              ? `- ${formatMoney(Math.abs(delta))}`
              : '';

        return (
          <TouchableOpacity
            key={opt.id}
            style={[styles.row, !available && styles.rowDisabled]}
            onPress={() => available && handlePressOption(opt.id)}
            disabled={!available}
            accessibilityRole={single ? 'radio' : 'checkbox'}
            accessibilityState={{ checked, disabled: !available }}
            accessibilityLabel={priceLabel ? `${opt.name}, ${priceLabel}` : opt.name}
          >
            <View style={[single ? styles.radioOuter : styles.checkBox, checked && styles.controlChecked]}>
              {checked ? (
                single ? <View style={styles.radioDot} /> : <Icon name="check" size={14} color={colors.onPrimary} />
              ) : null}
            </View>
            <Text style={[styles.optName, !available && styles.optNameDisabled]} numberOfLines={1}>
              {opt.name}
            </Text>
            {priceLabel ? <Text style={styles.optPrice}>{priceLabel}</Text> : null}
          </TouchableOpacity>
        );
      })}
    </Animated.View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    group: { marginTop: Spacing.lg },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    headerLeft: { flex: 1, paddingRight: Spacing.sm },
    groupTitle: { ...Typography.heading3, fontWeight: '800', color: colors.textPrimary },
    groupSub: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
    badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radii.pill },
    badgeReq: { backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint },
    badgeReqError: { backgroundColor: colors.danger },
    badgeOpt: { backgroundColor: colors.surfaceMuted },
    badgeText: { ...Typography.caption, fontWeight: '700' },
    badgeReqText: { color: colors.primary },
    badgeReqErrorText: { color: colors.textInverse },
    badgeOptText: { color: colors.textSecondary },
    maxWarn: { ...Typography.caption, color: colors.danger, fontWeight: '700', marginBottom: Spacing.xs },
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
      gap: Spacing.sm,
      paddingVertical: Spacing.xs,
    },
    rowDisabled: { opacity: 0.45 },
    radioOuter: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkBox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    controlChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
    radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.onPrimary },
    checkMark: { ...Typography.caption, color: colors.onPrimary, fontWeight: '800' },
    optName: { ...Typography.bodyMedium, color: colors.textPrimary, flex: 1 },
    optNameDisabled: { textDecorationLine: 'line-through' },
    optPrice: { ...Typography.bodySmall, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  });
