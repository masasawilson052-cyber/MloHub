import { useEffect, useState } from 'react';
import { OrderRepository } from '../repositories/orders.repository';
import { RestaurantPageRepository } from '../repositories/restaurantPage.repository';
import { CartItem } from '../services/cart/cartCore';
import { RestaurantPageDish } from '../types/restaurantPage';
import { ServerOrderPricingPreview } from '../utils/cartOfferProgress';
import { isOrderPricingError, mapOrderPricingErrorToMessage, OrderPricingErrorCode } from '../utils/checkoutPriceGuard';
import { CartLastOrderSummary } from '../components/cart/CartEmptyState';

export function useCartScreenPreview(args: {
  userId?: string | null;
  branchId: string | null;
  items: CartItem[];
  selectedFulfillment: 'Delivery' | 'Dine-In' | 'Takeaway';
  appliedPromoCode: string | null;
  t: (_key: string) => string;
}) {
  const { userId, branchId, items, selectedFulfillment, appliedPromoCode, t } = args;
  const [preview, setPreview] = useState<ServerOrderPricingPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewErrorCode, setPreviewErrorCode] = useState<OrderPricingErrorCode | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<RestaurantPageDish[]>([]);
  const [lastOrder, setLastOrder] = useState<CartLastOrderSummary | null>(null);

  useEffect(() => {
    if (!branchId || items.length === 0 || !userId) {
      setPreview(null);
      setPreviewError(null);
      setPreviewErrorCode(null);
      setPreviewLoading(false);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewErrorCode(null);
    OrderRepository.previewOrderPricing({
      branchId,
      items: items.map((i) => ({ menuItemId: i.dishId, quantity: i.quantity, selectedModifiers: i.selectedModifiers || null })),
      fulfillmentType: selectedFulfillment,
      promotionCode: appliedPromoCode,
    })
      .then((res) => {
        if (!active) return;
        if (!res) {
          setPreview(null);
          setPreviewErrorCode('PREVIEW_ERROR');
          setPreviewError(t('cartBlockPreviewError'));
          return;
        }
        if (isOrderPricingError(res)) {
          setPreview(null);
          setPreviewErrorCode(res.errorCode);
          setPreviewError(mapOrderPricingErrorToMessage(res.errorCode, t));
          return;
        }
        setPreview(res);
        setPromoError(appliedPromoCode && res.promotionWarning?.message ? res.promotionWarning.message : null);
      })
      .catch((err: any) => {
        if (active) {
          setPreview(null);
          setPreviewErrorCode('PREVIEW_ERROR');
          setPreviewError(err?.message || t('cartBlockPreviewError'));
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => { active = false; };
  }, [branchId, items, selectedFulfillment, appliedPromoCode, userId, t]);

  useEffect(() => {
    if (!branchId || items.length === 0) { setSuggestions([]); return; }
    let active = true;
    RestaurantPageRepository.getCartSuggestions(branchId, items.map((i) => i.dishId))
      .then((list) => { if (active) setSuggestions(list); })
      .catch(() => { if (active) setSuggestions([]); });
    return () => { active = false; };
  }, [branchId, items]);

  useEffect(() => {
    if (items.length > 0 || !userId) { setLastOrder(null); return; }
    let active = true;
    OrderRepository.listOrdersForCustomer(userId)
      .then((orders) => {
        if (!active || !Array.isArray(orders) || orders.length === 0) return;
        const latest = orders[0];
        const summary = (latest.items || []).map((it) => it.itemNameSnapshot).slice(0, 2).join(', ');
        setLastOrder({ orderId: latest.id, restaurantId: latest.restaurantId, restaurantName: latest.restaurantName || '', itemsSummary: summary, totalTzs: latest.totalTzs });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [items.length, userId]);

  return { preview, previewLoading, previewError, previewErrorCode, promoError, setPromoError, suggestions, lastOrder };
}
