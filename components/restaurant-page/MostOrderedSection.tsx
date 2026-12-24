import React, { useMemo, useRef } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Icon, SectionHeader } from '../ui';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { RestaurantPageMostOrderedDish } from '../../types/restaurantPage';
import { formatTzs } from '../../utils/formatters';

export interface MostOrderedSectionProps {
  dishes: RestaurantPageMostOrderedDish[];
  canAdd: boolean;
  getQty: (_dishId: string) => number;
  onPressDish: (_dish: RestaurantPageMostOrderedDish) => void;
  onAddDish: (_dish: RestaurantPageMostOrderedDish, _sourceRef: React.RefObject<View | null>) => void;
  onDeltaDish: (_dishId: string, _delta: number) => void;
}

const MostOrderedTile: React.FC<{
  dish: RestaurantPageMostOrderedDish;
  isFirst: boolean;
  canAdd: boolean;
  qty: number;
  onPressDish: () => void;
  onAddDish: (_sourceRef: React.RefObject<View | null>) => void;
  onDeltaDish: (_delta: number) => void;
}> = ({ dish, isFirst, canAdd, qty, onPressDish, onAddDish, onDeltaDish }) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const cardRef = useRef<View | null>(null);
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const name = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
  const photo = dish.photoCardUrl || dish.photoUrl;

  return (
    <View ref={cardRef} style={styles.tile}>
      <View style={styles.photoBox}>
        <TouchableOpacity onPress={onPressDish} activeOpacity={0.9} accessibilityRole="button" style={styles.photo}>
          {photo ? (
            <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Text style={styles.letter}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
        </TouchableOpacity>
        {isFirst ? (
          <View style={styles.rankBadge}>
            <Text style={styles.rankText}>{t('restPageMostOrderedRank1')}</Text>
          </View>
        ) : null}

        {canAdd && dish.isAvailable && !dish.isSoldOutToday ? (
          qty > 0 ? (
            <View style={styles.stepper}>
              <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDeltaDish(-1); }} accessibilityRole="button" accessibilityLabel={`Decrease ${name}`}>
                <Icon name="remove" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.stepQty}>{qty}</Text>
              <TouchableOpacity style={styles.stepBtn} onPress={(e) => { e?.stopPropagation?.(); onDeltaDish(1); }} accessibilityRole="button" accessibilityLabel={`Increase ${name}`}>
                <Icon name="add" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.plusBtn} onPress={(e) => { e?.stopPropagation?.(); onAddDish(cardRef); }} accessibilityRole="button" accessibilityLabel={`${t('restPageAddButton')} ${name}`}>
              <Icon name="add" size={18} color={colors.textPrimary} />
            </TouchableOpacity>
          )
        ) : null}
      </View>
      <TouchableOpacity onPress={onPressDish} activeOpacity={0.9} accessibilityRole="button">
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        <Text style={styles.price}>{formatTzs(dish.priceTzs)}</Text>
      </TouchableOpacity>
    </View>
  );
};

export const MostOrderedSection: React.FC<MostOrderedSectionProps> = ({
  dishes,
  canAdd,
  getQty,
  onPressDish,
  onAddDish,
  onDeltaDish,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (!dishes || dishes.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader title={t('restPageMostOrderedTitle')} subtitle={t('restPageMostOrderedSub')} />
      <FlatList
        horizontal
        data={dishes}
        keyExtractor={(item) => item.id}
        initialNumToRender={5}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        renderItem={({ item, index }) => (
          <MostOrderedTile
            dish={item}
            isFirst={index === 0}
            canAdd={canAdd}
            qty={getQty(item.id)}
            onPressDish={() => onPressDish(item)}
            onAddDish={(ref) => onAddDish(item, ref)}
            onDeltaDish={(delta) => onDeltaDish(item.id, delta)}
          />
        )}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    section: { marginTop: Spacing.md },
    listContent: { paddingHorizontal: Spacing.md, gap: Spacing.sm + 2 },
    tile: { width: 132 },
    photoBox: {
      width: 132,
      height: 132,
      borderRadius: Radii.lg,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: colors.surfaceMuted,
    },
    photo: { width: '100%', height: '100%' },
    photoPlaceholder: {
      width: '100%',
      height: '100%',
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    letter: { ...Typography.heading1, color: colors.primary },
    rankBadge: {
      position: 'absolute',
      top: 6,
      left: 6,
      backgroundColor: colors.textPrimary,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: Radii.full,
    },
    rankText: { ...Typography.caption, color: colors.card, fontWeight: '800' },
    plusBtn: {
      position: 'absolute',
      right: 6,
      bottom: 6,
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadows.floating,
    },
    stepper: {
      position: 'absolute',
      right: 6,
      bottom: 6,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: Radii.full,
      paddingHorizontal: 4,
      paddingVertical: 2,
      gap: 6,
      ...Shadows.floating,
    },
    stepBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
    stepQty: { ...Typography.label, color: colors.textPrimary, fontWeight: '800', fontVariant: ['tabular-nums'] },
    name: { ...Typography.bodySemiBold, color: colors.textPrimary, marginTop: 6 },
    price: { ...Typography.bodySmall, color: colors.textSecondary, fontWeight: '700', fontVariant: ['tabular-nums'] },
  });
