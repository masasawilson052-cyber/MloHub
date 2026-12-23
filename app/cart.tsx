import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('cart');
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useCartInteractionContext } from '../context/CartInteractionContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useBranchAvailabilityCheck } from '../hooks/useBranchAvailabilityCheck';
import { useFeeRules } from '../hooks/useFeeRules';
import { OrderRepository } from '../repositories/orders.repository';
import { RestaurantPageRepository } from '../repositories/restaurantPage.repository';
import { RestaurantPageDish } from '../types/restaurantPage';
import { CartItem } from '../services/cart/cartCore';
import { ServerOrderPricingPreview } from '../utils/cartOfferProgress';
import { checkoutBlockReason, CheckoutBlockCode } from '../utils/checkoutPriceGuard';
import { deliveryMinimumShortfall } from '../config/platformFees';
import { formatMoney } from '../utils/format';
import { ThemeColors } from '../theme/palettes';
import { Spacing } from '../theme/spacing';
import { Typography } from '../theme/typography';
import { Button, Icon } from '../components/ui';
import { CartChangedNotice } from '../components/cart/CartChangedNotice';
import { CartExtrasSection } from '../components/cart/CartExtrasSection';
import { CartLineItemRow } from '../components/cart/CartLineItemRow';
import { CartSuggestionsRow } from '../components/cart/CartSuggestionsRow';
import { CartBillCard } from '../components/cart/CartBillCard';
import { CartEmptyState, CartLastOrderSummary } from '../components/cart/CartEmptyState';
import { ClearCartConfirmSheet } from '../components/cart/ClearCartConfirmSheet';
import { NewCartConfirmSheet } from '../components/cart/NewCartConfirmSheet';
import { SignInSheet } from '../components/auth/SignInSheet';

export default function CartScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { showToast } = useToast();
  const { user } = useAuth();
  const { feeRules } = useFeeRules();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const {
    items,
    restaurantId,
    restaurantName,
    branchId,
    subtotalTzs,
    estimatedTotalBillTzs,
    updateQuantity,
    removeFromCart,
    restoreCartLine,
    clearCart,
    cartChanges,
    removedSoldOutItems,
    dismissCartChanges,
    appliedPromoCode,
    setAppliedPromoCode,
    selectedFulfillment,
    wantsUtensils,
    setWantsUtensils,
    pendingNewCartPrompt,
    resolveNewCartPrompt,
  } = useCart();
  const { openEditCartLine, requestAddToCart } = useCartInteractionContext();

  const [preview, setPreview] = useState<ServerOrderPricingPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<RestaurantPageDish[]>([]);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [clearSheetOpen, setClearSheetOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [lastOrder, setLastOrder] = useState<CartLastOrderSummary | null>(null);

  const effectiveBranchId = branchId || items[0]?.branchId || null;
  const lang = language === 'sw' ? 'sw' : 'en';

  const branchAvailability = useBranchAvailabilityCheck({
    visible: items.length > 0,
    branchId: effectiveBranchId,
    restaurantName,
    language: lang,
  });

  useEffect(() => {
    if (!effectiveBranchId || items.length === 0) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    setPreviewError(null);
    OrderRepository.previewOrderPricing({
      branchId: effectiveBranchId,
      items: items.map((i) => ({
        menuItemId: i.dishId,
        quantity: i.quantity,
        selectedModifiers: i.selectedModifiers || null,
      })),
      fulfillmentType: selectedFulfillment,
      promotionCode: appliedPromoCode,
    })
      .then((res) => {
        if (!active) return;
        setPreview(res);
        if (appliedPromoCode && res?.promotionWarning?.message) {
          setPromoError(res.promotionWarning.message);
        } else {
          setPromoError(null);
        }
      })
      .catch((err: any) => {
        if (active) {
          setPreview(null);
          setPreviewError(err?.message || t('cartBlockPreviewError'));
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => { active = false; };
  }, [effectiveBranchId, items, selectedFulfillment, appliedPromoCode, t]);

  useEffect(() => {
    if (!effectiveBranchId || items.length === 0) {
      setSuggestions([]);
      return;
    }
    let active = true;
    RestaurantPageRepository.getCartSuggestions(effectiveBranchId, items.map((i) => i.dishId))
      .then((list) => { if (active) setSuggestions(list); })
      .catch(() => { if (active) setSuggestions([]); });
    return () => { active = false; };
  }, [effectiveBranchId, items]);

  useEffect(() => {
    if (items.length > 0 || !user?.id) {
      setLastOrder(null);
      return;
    }
    let active = true;
    OrderRepository.listOrdersForCustomer(user.id)
      .then((orders) => {
        if (!active || !Array.isArray(orders) || orders.length === 0) return;
        const latest = orders[0];
        const summary = (latest.items || []).map((it) => it.itemNameSnapshot).slice(0, 2).join(', ');
        setLastOrder({
          orderId: latest.id,
          restaurantId: latest.restaurantId,
          restaurantName: latest.restaurantName || '',
          itemsSummary: summary,
          totalTzs: latest.totalTzs,
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [items.length, user?.id]);

  const shortfall = selectedFulfillment === 'Delivery'
    ? deliveryMinimumShortfall(subtotalTzs, feeRules)
    : 0;
  const blockCode: CheckoutBlockCode | null = checkoutBlockReason({
    isEmpty: items.length === 0,
    isClosed: branchAvailability.isUnavailable,
    isDeliveryUnderMinimum: shortfall > 0,
    isPreviewLoading: previewLoading,
    previewError,
    serverPreview: preview,
  });

  const blockMessage = useMemo(() => {
    if (!blockCode || blockCode === 'PREVIEW_LOADING') return null;
    if (blockCode === 'BELOW_MINIMUM') {
      return t('cartBlockBelowMin', {
        amount: formatMoney(shortfall),
        minimum: formatMoney(feeRules.deliveryMinOrderTzs),
      });
    }
    if (blockCode === 'CLOSED') return branchAvailability.unavailableMessage || t('cartBlockClosed');
    if (blockCode === 'ITEM_UNAVAILABLE') return t('cartBlockUnavailable');
    if (blockCode === 'PREVIEW_ERROR') return t('cartBlockPreviewError');
    return null;
  }, [blockCode, shortfall, feeRules.deliveryMinOrderTzs, branchAvailability.unavailableMessage, t]);

  const handleDecrement = (item: CartItem) => {
    const lineId = item.cartLineId || item.dishId;
    if (item.quantity > 1) {
      updateQuantity(lineId, item.quantity - 1);
      return;
    }
    const removedSnapshot = { ...item };
    removeFromCart(lineId);
    const name = lang === 'sw' && item.dishNameSwahili ? item.dishNameSwahili : item.dishName;
    showToast({
      message: t('cartRemovedUndo', { name: name }),
      type: 'info',
      duration: 5000,
      actionText: t('cartUndo'),
      onAction: () => restoreCartLine(removedSnapshot),
    });
  };

  const handleAddSuggestion = (dish: RestaurantPageDish) => {
    if (!restaurantId || !restaurantName) return;
    void requestAddToCart({
      dishId: dish.id,
      dishName: dish.nameEn,
      dishNameSwahili: dish.nameSw,
      description: dish.descriptionEn || undefined,
      descriptionSw: dish.descriptionSw || undefined,
      priceTzs: dish.priceTzs,
      imageUrl: dish.photoCardUrl || dish.photoUrl || undefined,
      restaurantId,
      restaurantName,
      branchId: effectiveBranchId || undefined,
      quantity: 1,
    });
  };

  const displayTotal = preview ? preview.totalTzs : estimatedTotalBillTzs;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('commonBack') || 'Back'}
        >
          <Icon name="back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>{t('cartTitle')}</Text>
        {items.length > 0 ? (
          <TouchableOpacity onPress={() => setClearSheetOpen(true)} accessibilityRole="button">
            <Text style={styles.clearLink}>{t('cartClearButton')}</Text>
          </TouchableOpacity>
        ) : <View style={styles.topSpacer} />}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          {items.length === 0 ? (
            <CartEmptyState
              onFindFood={() => router.replace('/')}
              lastOrder={lastOrder}
              onPressOrderAgain={lastOrder ? () => router.push(`/restaurant/${lastOrder.restaurantId}`) : undefined}
            />
          ) : (
            <>
              <CartChangedNotice
                changes={cartChanges}
                removedItems={removedSoldOutItems}
                onDismiss={dismissCartChanges}
              />

              <View style={styles.restRow}>
                <View style={styles.restMeta}>
                  <Text style={styles.restName}>{restaurantName}</Text>
                  <Text style={styles.restSub}>{selectedFulfillment}</Text>
                </View>
                {restaurantId ? (
                  <TouchableOpacity onPress={() => router.push(`/restaurant/${restaurantId}`)} accessibilityRole="button">
                    <Text style={styles.addMore}>{t('cartAddMore')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {items.map((item) => (
                <CartLineItemRow
                  key={item.cartLineId || item.dishId}
                  item={item}
                  onEdit={openEditCartLine}
                  onDecrement={handleDecrement}
                  onIncrement={(it) => updateQuantity(it.cartLineId || it.dishId, it.quantity + 1)}
                />
              ))}

              <CartSuggestionsRow dishes={suggestions} onAddSuggestion={handleAddSuggestion} />

              <CartExtrasSection
                wantsUtensils={wantsUtensils}
                onChangeWantsUtensils={setWantsUtensils}
                appliedPromoCode={appliedPromoCode}
                promoError={promoError}
                onApplyPromo={setAppliedPromoCode}
                onClearPromoError={() => setPromoError(null)}
              />

              <CartBillCard preview={preview} />
            </>
          )}
        </View>
      </ScrollView>

      {items.length > 0 ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
          <View style={styles.innerColumn}>
            {blockMessage ? <Text style={styles.blockMsg}>{blockMessage}</Text> : null}
            <Button
              title={t('cartGoToCheckout', { total: formatMoney(displayTotal) })}
              onPress={() => {
                if (!user?.id) {
                  setSignInOpen(true);
                } else {
                  router.push('/checkout' as any);
                }
              }}
              disabled={blockCode !== null}
              variant="primary"
              fullWidth
            />
          </View>
        </View>
      ) : null}

      <ClearCartConfirmSheet
        visible={clearSheetOpen}
        onConfirm={() => { clearCart(); setClearSheetOpen(false); }}
        onCancel={() => setClearSheetOpen(false)}
      />
      <NewCartConfirmSheet
        visible={Boolean(pendingNewCartPrompt)}
        prompt={pendingNewCartPrompt}
        onConfirmNewCart={() => resolveNewCartPrompt(true)}
        onKeepCurrentCart={() => resolveNewCartPrompt(false)}
      />
      <SignInSheet
        visible={signInOpen}
        onClose={() => setSignInOpen(false)}
        onSuccess={() => {
          setSignInOpen(false);
          router.push('/checkout' as any);
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
    },
    backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Typography.heading3, fontWeight: '800', color: colors.textPrimary },
    clearLink: { ...Typography.labelLarge, color: colors.danger },
    topSpacer: { width: 40 },
    scrollContent: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
    innerColumn: { width: '100%', maxWidth: 640, alignSelf: 'center' },
    restRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
    },
    restMeta: { flex: 1 },
    restName: { ...Typography.heading3, color: colors.textPrimary },
    restSub: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
    addMore: { ...Typography.labelLarge, color: colors.primary },
    footer: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.divider,
      backgroundColor: colors.card,
    },
    blockMsg: { ...Typography.caption, color: colors.danger, fontWeight: '700', marginBottom: Spacing.xs, textAlign: 'center' },
  });
