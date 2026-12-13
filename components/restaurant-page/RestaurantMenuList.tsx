import { pickLocalized } from '../../i18n/translate';
import React, { useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantPageCategory, RestaurantPageDish } from '../../types/restaurantPage';
import { Badge, Button, Card, FoodImage } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

import { translate } from '../../i18n/translate';
import { formatMoney } from '../../utils/format';
export interface RestaurantMenuListProps {
  categories: RestaurantPageCategory[];
  isTwoCol: boolean;
  onAddDish: (dish: RestaurantPageDish, sourceRef?: React.RefObject<View | null>) => void;
  isDishPending: (dishId: string) => boolean;
  getDishCartQty: (dishId: string) => number;
  onSectionLayout?: (categoryName: string, relY: number) => void;
  customMealsEnabled: boolean;
  onRequestCustomDish: () => void;
}

export const RestaurantMenuList: React.FC<RestaurantMenuListProps> = ({
  categories,
  isTwoCol,
  onAddDish,
  isDishPending,
  getDishCartQty,
  onSectionLayout,
  customMealsEnabled,
  onRequestCustomDish,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const imageRefs = useRef<Record<string, React.RefObject<View | null>>>({});

  const getImgRef = (dishId: string) => {
    if (!imageRefs.current[dishId]) {
      imageRefs.current[dishId] = React.createRef<View | null>();
    }
    return imageRefs.current[dishId];
  };

  if (categories.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyText}>{t('restPageMenuEmpty')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {categories.map((cat) => {
        const catTitle = language === 'sw' && cat.nameSw ? cat.nameSw : cat.nameEn;
        return (
          <View
            key={cat.id}
            style={styles.categoryGroup}
            onLayout={(e) => onSectionLayout?.(catTitle, e.nativeEvent.layout.y)}
          >
            <View style={styles.categoryHeader}>
              <Text style={styles.categoryTitle}>{catTitle}</Text>
              <Text style={styles.categoryCount}>
                {cat.dishes.length}{' '}
                {cat.dishes.length === 1 ? t('restPageItemSingular') : t('restPageItemPlural')}
              </Text>
            </View>

            <View style={isTwoCol ? styles.twoColGrid : styles.singleCol}>
              {cat.dishes.map((dish, idx) => {
                const primaryName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.nameEn;
                const secondaryRaw = pickLocalized(language, dish.nameSw, dish.nameEn);
                const secondaryName =
                  secondaryRaw && secondaryRaw.trim().toLowerCase() !== primaryName.trim().toLowerCase()
                    ? secondaryRaw
                    : null;
                const desc =
                  language === 'sw' && dish.descriptionSw
                    ? dish.descriptionSw
                    : dish.descriptionEn || '';

                const cartQty = getDishCartQty(dish.id);
                const pending = isDishPending(dish.id);
                const soldOut = dish.isSoldOutToday || !dish.isAvailable;
                const showLowStock =
                  !soldOut &&
                  dish.remainingToday != null &&
                  dish.remainingToday > 0 &&
                  dish.remainingToday <= 3;
                const ref = getImgRef(dish.id);

                return (
                  <View key={dish.id} style={isTwoCol ? styles.twoColItem : undefined}>
                    <Card
                      variant="outlined"
                      padding="sm"
                      onPress={soldOut || pending ? undefined : () => onAddDish(dish, ref)}
                      style={[styles.dishCard, soldOut && styles.dishCardSoldOut]}
                    >
                      <View style={styles.dishRow}>
                        {dish.photoUrl || dish.photoCardUrl ? (
                          <View ref={ref} collapsable={false} style={styles.thumbWrap}>
                            <FoodImage
                              source={dish.photoUrl || dish.photoCardUrl || ''}
                              cardSource={dish.photoCardUrl || undefined}
                              targetWidth={240}
                              style={StyleSheet.absoluteFill}
                              priority={idx < 4 ? 'high' : 'normal'}
                              isAboveFold={idx < 4}
                              alt={primaryName}
                            />
                          </View>
                        ) : null}

                        <View style={styles.dishBody}>
                          <Text style={styles.dishName} numberOfLines={2}>
                            {primaryName}
                          </Text>
                          {secondaryName ? (
                            <Text style={styles.secondaryName} numberOfLines={1}>
                              {secondaryName}
                            </Text>
                          ) : null}
                          {desc ? (
                            <Text style={styles.dishDesc} numberOfLines={2}>
                              {desc}
                            </Text>
                          ) : null}

                          <View style={styles.badgesRow}>
                            {soldOut ? (
                              <Badge label={t('discoverySoldOutToday')} variant="error" size="sm" />
                            ) : showLowStock ? (
                              <Badge
                                label={t('discoveryOnlyLeftToday').replace('{count}', String(dish.remainingToday))}
                                variant="warning"
                                size="sm"
                              />
                            ) : null}
                            {dish.hasModifiers && !soldOut ? (
                              <Badge label={t('restPageCustomizeLabel')} variant="neutral" size="sm" />
                            ) : null}
                          </View>

                          <View style={styles.priceActionRow}>
                            <Text style={styles.price}>{formatMoney(dish.priceTzs)}</Text>

                            <TouchableOpacity
                              style={[
                                styles.addBtn,
                                cartQty > 0 && styles.addBtnActive,
                                (soldOut || pending) && styles.addBtnDisabled,
                              ]}
                              onPress={() => {
                                if (!soldOut && !pending) onAddDish(dish, ref);
                              }}
                              disabled={soldOut || pending}
                              activeOpacity={0.8}
                              accessibilityRole="button"
                              accessibilityLabel={`${t('restPageAddButton')} ${primaryName}`}
                            >
                              <Ionicons
                                name={cartQty > 0 ? 'checkmark' : 'add'}
                                size={16}
                                color={soldOut ? colors.textMuted : colors.onPrimary}
                              />
                              <Text style={[styles.addBtnText, soldOut && styles.addBtnTextDisabled]}>
                                {cartQty > 0 ? String(cartQty) : t('restPageAddButton')}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    </Card>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}

      {customMealsEnabled ? (
        <View style={styles.customFooterWrap}>
          <Button
            title={t('restPageCustomDishLink')}
            variant="ghost"
            size="sm"
            onPress={onRequestCustomDish}
          />
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      gap: Spacing.lg,
    },
    emptyWrap: {
      padding: Spacing.xl,
      alignItems: 'center',
    },
    emptyText: {
      ...Typography.body,
      color: colors.textSecondary,
    },
    categoryGroup: {
      gap: Spacing.sm,
    },
    categoryHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
    },
    categoryTitle: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    categoryCount: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
    },
    singleCol: {
      gap: Spacing.sm,
    },
    twoColGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    twoColItem: {
      width: '48.8%',
    },
    dishCard: {
      overflow: 'hidden',
    },
    dishCardSoldOut: {
      opacity: 0.62,
    },
    dishRow: {
      flexDirection: 'row',
      gap: Spacing.sm + 2,
      alignItems: 'flex-start',
    },
    thumbWrap: {
      width: 84,
      height: 84,
      borderRadius: Radii.md,
      overflow: 'hidden',
      backgroundColor: colors.primarySoft,
    },
    dishBody: {
      flex: 1,
      gap: Spacing.xxs + 1,
    },
    dishName: {
      ...Typography.bodySemiBold,
      color: colors.textPrimary,
    },
    secondaryName: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    dishDesc: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    badgesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.xs,
      marginTop: 2,
    },
    priceActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.xs,
      gap: Spacing.sm,
    },
    price: {
      ...Typography.price,
      color: colors.primary,
    },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs + 2,
      borderRadius: Radii.full,
      minHeight: 36,
    },
    addBtnActive: {
      backgroundColor: colors.success,
    },
    addBtnDisabled: {
      backgroundColor: colors.surfaceMuted,
    },
    addBtnText: {
      ...Typography.labelLarge,
      color: colors.onPrimary,
    },
    addBtnTextDisabled: {
      color: colors.textMuted,
    },
    customFooterWrap: {
      alignItems: 'center',
      paddingTop: Spacing.xs,
    },
  });
