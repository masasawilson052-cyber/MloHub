import React, { useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { RestaurantPageDish } from '../../types/restaurantPage';
import { formatTzs } from '../../utils/formatters';

export interface MenuDishRowProps {
  dish: RestaurantPageDish;
  canAdd: boolean;
  qty: number;
  onPress: (_dish: RestaurantPageDish) => void;
  onAdd: (_dish: RestaurantPageDish, _sourceRef: React.RefObject<View | null>) => void;
  onDelta: (_dishId: string, _delta: number) => void;
}

export const MenuDishRow: React.FC<MenuDishRowProps> = ({
  dish,
  canAdd,
  qty,
  onPress,
  onAdd,
  onDelta,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const rowRef = useRef<View | null>(null);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const name = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
  const rawDesc = language === 'sw' && dish.descriptionSw ? dish.descriptionSw : dish.descriptionEn;
  const unavailable = dish.isSoldOutToday || !dish.isAvailable;
  const desc = dish.isSoldOutToday
    ? t('restPageSoldOutTodaySub')
    : !dish.isAvailable
      ? t('restPageNotAvailableSubRow')
      : rawDesc;
  const photo = dish.photoCardUrl || dish.photoUrl;

  return (
    <View
      ref={rowRef}
      style={[styles.row, unavailable && styles.rowDimmed]}
    >
      <TouchableOpacity
        style={styles.left}
        onPress={() => onPress(dish)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={name}
      >
        <Text style={styles.name} numberOfLines={2}>{name}</Text>
        {desc ? <Text style={styles.desc} numberOfLines={2}>{desc}</Text> : null}
        <View style={styles.priceRow}>
          <Text style={styles.price}>{formatTzs(dish.priceTzs)}</Text>
          {!unavailable && dish.remainingToday != null && dish.remainingToday > 0 && dish.remainingToday <= 3 ? (
            <Text style={styles.fewLeft}>{t('restPageOnlyLeft', { n: dish.remainingToday })}</Text>
          ) : null}
        </View>
      </TouchableOpacity>

      {photo ? (
        <View style={styles.photoBox}>
          <TouchableOpacity style={styles.photoTap} onPress={() => onPress(dish)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={name}>
            <AppImage
              source={photo}
              preset="dishCard"
              fallbackName={name}
              style={styles.photo}
            />
          </TouchableOpacity>
          {unavailable ? (
            <View style={styles.soldPill}>
              <Text style={styles.soldText}>{t('restPageSoldOutPill')}</Text>
            </View>
          ) : canAdd ? (
            qty > 0 ? (
              <View style={styles.stepper}>
                <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.id, -1); }} accessibilityRole="button" accessibilityLabel={`Decrease ${name}`}>
                  <Icon name="remove" size={14} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.stepQty}>{qty}</Text>
                <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.id, 1); }} accessibilityRole="button" accessibilityLabel={`Increase ${name}`}>
                  <Icon name="add" size={14} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={styles.plusBtn} onPress={(e) => { e?.stopPropagation?.(); onAdd(dish, rowRef); }} accessibilityRole="button" accessibilityLabel={`${t('restPageAddButton')} ${name}`}>
                <Icon name="add" size={18} color={colors.textPrimary} />
              </TouchableOpacity>
            )
          ) : null}
        </View>
      ) : canAdd && !unavailable ? (
        qty > 0 ? (
          <View style={styles.inlineStepper}>
            <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.id, -1); }} accessibilityRole="button" accessibilityLabel={`Decrease ${name}`}>
              <Icon name="remove" size={14} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.stepQty}>{qty}</Text>
            <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.id, 1); }} accessibilityRole="button" accessibilityLabel={`Increase ${name}`}>
              <Icon name="add" size={14} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.inlinePlusBtn} onPress={(e) => { e?.stopPropagation?.(); onAdd(dish, rowRef); }} accessibilityRole="button" accessibilityLabel={`${t('restPageAddButton')} ${name}`}>
            <Icon name="add" size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        )
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.sm + 4,
      paddingHorizontal: Spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: Spacing.sm,
    },
    rowDimmed: { opacity: 0.5 },
    left: { flex: 1, gap: 4 },
    name: { ...Typography.bodySemiBold, fontWeight: '800', color: colors.textPrimary },
    desc: { ...Typography.bodySmall, color: colors.textMuted },
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: 2 },
    price: { ...Typography.body, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    fewLeft: { ...Typography.caption, color: colors.warning, fontWeight: '700' },
    photoBox: { width: 96, height: 96, borderRadius: 14, overflow: 'hidden', position: 'relative', backgroundColor: colors.surfaceMuted },
    photoTap: { width: '100%', height: '100%' },
    photo: { width: '100%', height: '100%' },
    soldPill: {
      position: 'absolute',
      bottom: 6,
      left: 6,
      right: 6,
      backgroundColor: 'rgba(20, 17, 15, 0.82)',
      borderRadius: Radii.full,
      paddingVertical: 3,
      alignItems: 'center',
    },
    soldText: { ...Typography.caption, color: colors.white, fontWeight: '700' },
    plusBtn: {
      position: 'absolute',
      right: 4,
      bottom: 4,
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadows.floating,
    },
    inlinePlusBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepper: {
      position: 'absolute',
      right: 4,
      bottom: 4,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: Radii.full,
      paddingHorizontal: 4,
      paddingVertical: 2,
      gap: 4,
      ...Shadows.floating,
    },
    inlineStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 6,
      paddingVertical: 4,
      gap: 6,
    },
    stepBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
    stepQty: { ...Typography.label, color: colors.textPrimary, fontWeight: '800', fontVariant: ['tabular-nums'] },
  });
