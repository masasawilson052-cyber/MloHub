import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radii, Spacing, Shadows } from '../../constants/theme';
import { formatTzs } from '../../utils/formatters';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { measureViewRect } from '../../utils/dishMeasure';
import { useLanguage } from '../../context/LanguageContext';
import { FoodImage } from '../ui/FoodImage';
import { HeartButton } from '../favourites/HeartButton';
import { useFavouriteDishes } from '../../hooks/useFavouriteDishes';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface DishDetailItem {
  id: string;
  name: string;
  nameSw?: string;
  desc?: string;
  priceNum: number;
  imageUrl?: string;
  imageCardUrl?: string;
  photoCardUrl?: string;
  rating?: number;
  reviews?: number;
  restaurantId: string;
  restaurantName: string;
  branchId?: string;
  branchName?: string;
  dietaryTags?: string[];
}

interface DishDetailModalProps {
  visible: boolean;
  dish: DishDetailItem | null;
  onClose: () => void;
}

export const DishDetailModal: React.FC<DishDetailModalProps> = ({
  visible,
  dish,
  onClose,
}) => {
  const { colors } = useTheme();
  const { favouriteDishIds, toggleFavouriteDish } = useFavouriteDishes();
  const styles = useThemedStyles(createStyles);
  const { language } = useLanguage();
  const { requestAddToCart, isDishAddPending } = useCartInteraction();
  const [quantity, setQuantity] = useState(1);
  const [imageError, setImageError] = useState(false);
  const dishImageRef = useRef<View | null>(null);

  useEffect(() => {
    if (visible) {
      setQuantity(1);
      setImageError(false);
    }
  }, [visible, dish?.id]);

  if (!dish) return null;

  const displayName = language === 'sw' && dish.nameSw ? dish.nameSw : dish.name;
  const totalPrice = dish.priceNum * quantity;
  const hasRealImage = Boolean(dish.imageUrl && !imageError);
  const isAddPending = isDishAddPending(dish.id);

  const handleAddToCart = async () => {
    if (isAddPending) return;
    const targetBranchId = dish.branchId || dish.restaurantId;
    const selectedQty = quantity;
    const realImageUrl = hasRealImage ? dish.imageUrl : undefined;
    const measuredRect = realImageUrl ? await measureViewRect(dishImageRef) : null;

    const outcome = await requestAddToCart(
      {
        dishId: dish.id,
        dishName: dish.name,
        dishNameSwahili: dish.nameSw,
        description: dish.desc,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurantName,
        branchId: targetBranchId,
        branchName: dish.branchName || dish.restaurantName,
        priceTzs: dish.priceNum,
        quantity: selectedQty,
        imageUrl: realImageUrl,
      },
      {
        sourceRect: measuredRect,
        sourceRef: dishImageRef,
      }
    );

    if (outcome === 'ADDED' || outcome === 'REPLACED_CART') {
      setQuantity(1);
      onClose();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheetContainer}>
          {/* Close button */}
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={20} color={colors.brandInk} />
          </TouchableOpacity>

          {/* Dish Image */}
          <View style={styles.imageBox}>
            <View ref={dishImageRef} collapsable={false} style={styles.dishImage}>
              <FoodImage
                source={dish.imageUrl}
                cardSource={dish.imageCardUrl || dish.photoCardUrl}
                targetWidth={1200}
                style={styles.dishImage}
                priority="high"
                alt={dish.name}
                onError={() => setImageError(true)}
              />
            </View>
            <View style={{ position: 'absolute', top: 12, left: 12 }}>
              <HeartButton
                saved={favouriteDishIds.has(dish.id)}
                onPress={() => void toggleFavouriteDish(dish.id)}
                accessibilityLabel={translate('savedFavorites', language)}
              />
            </View>
          </View>

          <ScrollView style={styles.contentScroll} showsVerticalScrollIndicator={false}>
            {/* Header info */}
            <View style={styles.headerInfo}>
              <Text style={styles.dishTitle}>{displayName}</Text>
              <Text style={styles.restaurantName}>{dish.restaurantName}</Text>

              {/* Rating if available */}
              {dish.rating && dish.rating > 0 ? (
                <View style={styles.ratingRow}>
                  <Ionicons name="star" size={14} color={colors.warning} />
                  <Text style={styles.ratingText}>{dish.rating.toFixed(1)}</Text>
                  {dish.reviews && dish.reviews > 0 ? (
                    <Text style={styles.reviewsText}>({dish.reviews} {translate("customer.dishDetail.reviews", language)})</Text>
                  ) : null}
                </View>
              ) : null}

              {/* Price */}
              <Text style={styles.priceText}>{formatTzs(dish.priceNum)}</Text>

              {/* Dietary Tags if canonical data exists */}
              {dish.dietaryTags && dish.dietaryTags.length > 0 ? (
                <View style={styles.tagsRow}>
                  {dish.dietaryTags.map((tag) => (
                    <View key={tag} style={styles.tagPill}>
                      <Text style={styles.tagText}>{tag}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Description */}
              {dish.desc ? (
                <View style={styles.descSection}>
                  <Text style={styles.descTitle}>{translate("customer.dishDetail.description", language)}</Text>
                  <Text style={styles.descBody}>{dish.desc}</Text>
                </View>
              ) : null}
            </View>
          </ScrollView>

          {/* Quantity and Add to Cart Action Footer */}
          <View style={styles.footerBar}>
            <View style={styles.qtyControl}>
              <TouchableOpacity
                style={styles.qtyBtn}
                onPress={() => setQuantity(Math.max(1, quantity - 1))}
                disabled={quantity <= 1}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
              >
                <Ionicons name="remove" size={18} color={quantity <= 1 ? colors.subtle : colors.brandInk} />
              </TouchableOpacity>
              <Text style={styles.qtyText}>{quantity}</Text>
              <TouchableOpacity
                style={styles.qtyBtn}
                onPress={() => setQuantity(quantity + 1)}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
              >
                <Ionicons name="add" size={18} color={colors.brandInk} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[
                styles.addCartBtn,
                (!Boolean(dish.branchId) || isAddPending) && {
                  opacity: 0.65,
                  backgroundColor: !Boolean(dish.branchId) ? colors.subtle : colors.primary,
                },
              ]}
              onPress={handleAddToCart}
              disabled={!Boolean(dish.branchId) || isAddPending}
              activeOpacity={0.88}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={!Boolean(dish.branchId) ? "Branch unavailable" : "Add to cart"}
            >
              <Text style={styles.addCartText}>
                {!Boolean(dish.branchId)
                  ? (translate("customer.dishDetail.branchUnavailable", language))
                  : isAddPending
                  ? (translate("customer.dishDetail.adding", language))
                  : (translate("customer.dishDetail.addToCart", language, { v0: formatTzs(totalPrice) }))}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: colors.card,
    borderTopLeftRadius: Radii.xxl,
    borderTopRightRadius: Radii.xxl,
    maxHeight: '85%',
    position: 'relative',
    ...Shadows.lg,
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceInteractive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageBox: {
    height: 220,
    width: '100%',
    borderTopLeftRadius: Radii.xxl,
    borderTopRightRadius: Radii.xxl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceInteractive,
  },
  dishImage: {
    width: '100%',
    height: '100%',
  },
  placeholderBox: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderEmoji: {
    fontSize: Typography.display.fontSize,
  },
  contentScroll: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
  },
  headerInfo: {
    gap: 6,
    paddingBottom: Spacing.xl,
  },
  dishTitle: {
    fontSize: Typography.title.fontSize,
    fontWeight: '900',
    color: colors.textPrimary,
    fontFamily: undefined,
  },
  restaurantName: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  starIcon: {
    color: colors.warning,
    fontSize: Typography.bodySmall.fontSize,
  },
  ratingText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  reviewsText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
  },
  priceText: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '900',
    color: colors.primary,
    marginTop: 4,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
    backgroundColor: colors.surfaceInteractive,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  tagText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  descSection: {
    marginTop: Spacing.md,
    gap: 4,
  },
  descTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  descBody: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.card,
  },
  qtyControl: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceInteractive,
    borderRadius: Radii.full,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    paddingHorizontal: 12,
  },
  addCartBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: Radii.xl,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.md,
  },
  addCartText: {
    color: colors.onPrimary,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
});
