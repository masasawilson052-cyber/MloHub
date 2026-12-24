import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { OrderService, OrderQuote } from '../services/OrderService';
import { RealtimeService } from '../services/RealtimeService';
import { useFeeRules } from '../hooks/useFeeRules';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import { useCartHydration } from '../hooks/useCartHydration';
import { useBranchDeliveryCapability } from '../hooks/useBranchDeliveryCapability';
import { saveCartToStorage, clearCartStorage } from '../utils/cartStorage';
import { CartChangeEntry } from '../services/cart/cartChanges';
import type { NewCartPromptData } from '../components/cart/NewCartConfirmSheet';
import {
  CartAddOutcome,
  ModifierOptionSelection,
  CartItem,
  CartItemInput,
  CartStateSnapshot,
  createCartLineSignature,
  normalizeCartItemInput,
  mergeCartItemList,
  processCartAddRequest,
} from '../services/cart/cartCore';

export type { CartAddOutcome, ModifierOptionSelection, CartItem, CartItemInput, CartStateSnapshot };
export { createCartLineSignature, normalizeCartItemInput, mergeCartItemList, processCartAddRequest };

export interface CartContextType {
  items: CartItem[];
  restaurantId: string | null;
  restaurantName: string | null;
  branchId: string | null;
  branchName: string | null;
  pricingDisclaimer: string;
  customerServiceFeeTzs: number;
  minimumOrderValueTzs: number;
  addToCart: (_item: Omit<CartItem, 'quantity'> & { quantity?: number }) => Promise<CartAddOutcome>;
  removeFromCart: (_cartLineIdOrDishId: string) => void;
  restoreCartLine: (_item: CartItem) => void;
  replaceCartLine: (_oldCartLineId: string, _updatedItem: CartItemInput & { quantity: number }) => void;
  updateQuantity: (_cartLineIdOrDishId: string, _quantity: number) => void;
  clearCart: () => void;
  totalItems: number;
  subtotalTzs: number;
  deliveryFeeTzs: number;
  serviceFeeTzs: number;
  totalBillTzs: number;
  isCartOpen: boolean;
  setIsCartOpen: (_open: boolean) => void;
  getOrderQuote: (_diningOption?: 'Delivery' | 'Dine-In' | 'Takeaway', _deliveryFeeTzs?: number) => OrderQuote;
  lowestDeliveryFeeTzs: number | null;
  deliveryPricingMode: 'ROUTE_DISTANCE' | 'FIXED_ZONE';
  supportsDelivery: boolean;
  estimatedTotalBillTzs: number;
  cartUpdatedNotice: string | null;
  clearCartUpdatedNotice: () => void;
  cartChanges: CartChangeEntry[];
  removedSoldOutItems: CartItem[];
  dismissCartChanges: () => void;
  appliedPromoCode: string | null;
  setAppliedPromoCode: (_code: string | null) => void;
  selectedFulfillment: 'Delivery' | 'Dine-In' | 'Takeaway';
  setSelectedFulfillment: (_fulfillment: 'Delivery' | 'Dine-In' | 'Takeaway') => void;
  wantsUtensils: boolean;
  setWantsUtensils: (_val: boolean) => void;
  pendingNewCartPrompt: NewCartPromptData | null;
  resolveNewCartPrompt: (_confirmed: boolean) => void;
  isHydrated: boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{
  children: React.ReactNode;
  confirmNewCart?: (_prompt: NewCartPromptData) => Promise<boolean>;
}> = ({ children, confirmNewCart }) => {
  const [items, setItems] = useState<CartItem[]>([]);
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartUpdatedNotice, setCartUpdatedNotice] = useState<string | null>(null);
  const [cartChanges, setCartChanges] = useState<CartChangeEntry[]>([]);
  const [removedSoldOutItems, setRemovedSoldOutItems] = useState<CartItem[]>([]);
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [selectedFulfillment, setSelectedFulfillment] = useState<'Delivery' | 'Dine-In' | 'Takeaway'>('Delivery');
  const [wantsUtensils, setWantsUtensils] = useState(false);
  const [pendingNewCartPrompt, setPendingNewCartPrompt] = useState<NewCartPromptData | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const { feeRules } = useFeeRules();
  const minimumOrderValueTzs = feeRules.minimumOrderValueTzs;
  const { user } = useAuth();
  const { t } = useLanguage();

  const itemsRef = useRef<CartItem[]>([]);
  const restaurantIdRef = useRef<string | null>(null);
  const restaurantNameRef = useRef<string | null>(null);
  const branchIdRef = useRef<string | null>(null);
  const branchNameRef = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null>(user?.id || null);
  const newCartResolverRef = useRef<((_confirmed: boolean) => void) | null>(null);

  const clearCartUpdatedNotice = useCallback(() => setCartUpdatedNotice(null), []);
  const dismissCartChanges = useCallback(() => {
    setCartChanges([]);
    setRemovedSoldOutItems([]);
  }, []);

  const resolveNewCartPrompt = useCallback((confirmed: boolean) => {
    setPendingNewCartPrompt(null);
    const resolver = newCartResolverRef.current;
    newCartResolverRef.current = null;
    resolver?.(confirmed);
  }, []);

  useEffect(() => {
    if (prevUserIdRef.current && !user?.id) {
      itemsRef.current = [];
      restaurantIdRef.current = null;
      restaurantNameRef.current = null;
      branchIdRef.current = null;
      branchNameRef.current = null;
      setItems([]);
      setRestaurantId(null);
      setRestaurantName(null);
      setBranchId(null);
      setBranchName(null);
      setAppliedPromoCode(null);
      setWantsUtensils(false);
      setCartChanges([]);
      setRemovedSoldOutItems([]);
      clearCartStorage();
    }
    prevUserIdRef.current = user?.id || null;
  }, [user?.id]);

  useCartHydration({
    onHydrationComplete: () => setIsHydrated(true),
    onHydrated: (stored) => {
      itemsRef.current = stored.items;
      restaurantIdRef.current = stored.restaurantId;
      restaurantNameRef.current = stored.restaurantName;
      branchIdRef.current = stored.branchId;
      branchNameRef.current = stored.branchName;
      setItems(stored.items);
      setRestaurantId(stored.restaurantId);
      setRestaurantName(stored.restaurantName);
      setBranchId(stored.branchId);
      setBranchName(stored.branchName);
      setWantsUtensils(Boolean(stored.wantsUtensils));
    },
    onNotice: (notice) => setCartUpdatedNotice(notice),
  });

  useEffect(() => {
    itemsRef.current = items;
    if (items.length === 0) {
      restaurantIdRef.current = null;
      restaurantNameRef.current = null;
      branchIdRef.current = null;
      branchNameRef.current = null;
      setRestaurantId(null);
      setRestaurantName(null);
      setBranchId(null);
      setBranchName(null);
      setAppliedPromoCode(null);
      setWantsUtensils(false);
      clearCartStorage();
    } else {
      const restId = items[0].restaurantId;
      const restName = items[0].restaurantName;
      const bId = items[0].branchId || null;
      const bName = items[0].branchName || null;
      restaurantIdRef.current = restId;
      restaurantNameRef.current = restName;
      branchIdRef.current = bId;
      branchNameRef.current = bName;
      setRestaurantId(restId);
      setRestaurantName(restName);
      setBranchId(bId);
      setBranchName(bName);
      saveCartToStorage(restId, restName, bId, bName, items, wantsUtensils);
    }
  }, [items, wantsUtensils]);

  const { deliveryPricingMode, lowestDeliveryFeeTzs, supportsDelivery } = useBranchDeliveryCapability(branchId, items);

  useEffect(() => {
    if (!restaurantId) return;
    const unsubscribe = RealtimeService.subscribeToMenu(restaurantId, (event) => {
      const payload = event.payload;
      if (!payload || !payload.menuItemId) return;

      const newChanges: CartChangeEntry[] = [];
      const soldOutLines: CartItem[] = [];

      setItems((currentItems) => {
        let touched = false;
        const nextItems: CartItem[] = [];
        for (const item of currentItems) {
          if (item.dishId !== payload.menuItemId) {
            nextItems.push(item);
            continue;
          }
          if (payload.isAvailable === false || payload.stockQuantity === 0) {
            touched = true;
            soldOutLines.push(item);
            newChanges.push({
              kind: 'sold_out',
              dishId: item.dishId,
              dishName: item.dishName,
              dishNameSwahili: item.dishNameSwahili,
            });
            continue;
          }
          if (payload.priceTzs && payload.priceTzs !== item.priceTzs) {
            touched = true;
            newChanges.push({
              kind: payload.priceTzs > item.priceTzs ? 'price_up' : 'price_down',
              dishId: item.dishId,
              dishName: item.dishName,
              dishNameSwahili: item.dishNameSwahili,
              oldPriceTzs: item.priceTzs,
              newPriceTzs: payload.priceTzs,
            });
            nextItems.push({ ...item, priceTzs: payload.priceTzs });
            continue;
          }
          nextItems.push(item);
        }
        if (touched) {
          itemsRef.current = nextItems;
          return nextItems;
        }
        return currentItems;
      });

      if (newChanges.length > 0) setCartChanges((prev) => [...prev, ...newChanges]);
      if (soldOutLines.length > 0) setRemovedSoldOutItems((prev) => [...prev, ...soldOutLines]);
    });
    return () => { unsubscribe(); };
  }, [restaurantId]);

  const addToCart = useCallback(
    async (newItem: Omit<CartItem, 'quantity'> & { quantity?: number }): Promise<CartAddOutcome> => {
      const snapshot: CartStateSnapshot = {
        items: itemsRef.current,
        restaurantId: restaurantIdRef.current,
        restaurantName: restaurantNameRef.current,
        branchId: branchIdRef.current,
        branchName: branchNameRef.current,
      };

      const { state: nextState, outcome } = await processCartAddRequest(snapshot, newItem, async () => {
        const promptData: NewCartPromptData = {
          oldRestaurantName: snapshot.restaurantName || 'Current restaurant',
          newRestaurantName: newItem.restaurantName,
          newDishName: newItem.dishName,
          oldItemCount: snapshot.items.reduce((acc, i) => acc + i.quantity, 0),
          oldItemNames: snapshot.items.map((i) => i.dishName),
          oldSubtotalTzs: snapshot.items.reduce((acc, i) => acc + i.priceTzs * i.quantity, 0),
        };
        if (confirmNewCart) return confirmNewCart(promptData);
        return new Promise<boolean>((resolve) => {
          newCartResolverRef.current = resolve;
          setPendingNewCartPrompt(promptData);
        });
      });

      if (outcome === 'ADDED' || outcome === 'REPLACED_CART') {
        if (outcome === 'REPLACED_CART') {
          setWantsUtensils(false);
          setCartChanges([]);
          setRemovedSoldOutItems([]);
        }
        itemsRef.current = nextState.items;
        restaurantIdRef.current = nextState.restaurantId;
        restaurantNameRef.current = nextState.restaurantName;
        branchIdRef.current = nextState.branchId;
        branchNameRef.current = nextState.branchName;
        setItems(nextState.items);
        setRestaurantId(nextState.restaurantId);
        setRestaurantName(nextState.restaurantName);
        setBranchId(nextState.branchId);
        setBranchName(nextState.branchName);
      }
      return outcome;
    },
    [confirmNewCart]
  );

  const removeFromCart = useCallback((cartLineIdOrDishId: string) => {
    setItems((prev) => {
      const next = prev.filter((i) => {
        const lineId = i.cartLineId || createCartLineSignature(i.dishId, i.selectedModifiers || i.rpcModifiersPayload, i.notes);
        if (lineId === cartLineIdOrDishId) return false;
        if (i.dishId === cartLineIdOrDishId && !i.selectedModifiers?.length && !i.notes) return false;
        return true;
      });
      itemsRef.current = next;
      return next;
    });
  }, []);

  const restoreCartLine = useCallback((item: CartItem) => {
    const normalized = normalizeCartItemInput(item);
    setItems((prev) => {
      const next = mergeCartItemList(prev, normalized);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const replaceCartLine = useCallback(
    (oldCartLineId: string, updatedItem: CartItemInput & { quantity: number }) => {
      const normalized = normalizeCartItemInput({ ...updatedItem, cartLineId: oldCartLineId });
      setItems((prev) => {
        const next = prev.map((i) => {
          const lineId = i.cartLineId || createCartLineSignature(i.dishId, i.selectedModifiers || i.rpcModifiersPayload, i.notes);
          return lineId === oldCartLineId ? normalized : i;
        });
        itemsRef.current = next;
        return next;
      });
    },
    []
  );

  const updateQuantity = useCallback(
    (cartLineIdOrDishId: string, quantity: number) => {
      if (quantity <= 0) {
        removeFromCart(cartLineIdOrDishId);
        return;
      }
      setItems((prev) => {
        const next = prev.map((i) => {
          const lineId = i.cartLineId || createCartLineSignature(i.dishId, i.selectedModifiers || i.rpcModifiersPayload, i.notes);
          if (lineId === cartLineIdOrDishId || (i.dishId === cartLineIdOrDishId && !i.selectedModifiers?.length && !i.notes)) {
            return { ...i, quantity };
          }
          return i;
        });
        itemsRef.current = next;
        return next;
      });
    },
    [removeFromCart]
  );

  const clearCart = useCallback(() => {
    itemsRef.current = [];
    restaurantIdRef.current = null;
    restaurantNameRef.current = null;
    branchIdRef.current = null;
    branchNameRef.current = null;
    setItems([]);
    setRestaurantId(null);
    setRestaurantName(null);
    setBranchId(null);
    setBranchName(null);
    setAppliedPromoCode(null);
    setWantsUtensils(false);
    setCartChanges([]);
    setRemovedSoldOutItems([]);
  }, []);

  const getOrderQuote = useCallback(
    (diningOption: 'Delivery' | 'Dine-In' | 'Takeaway' = 'Delivery', deliveryFeeTzs?: number): OrderQuote =>
      OrderService.quoteOrder({
        items: items.map((i) => ({ unitPriceTzs: i.priceTzs, quantity: i.quantity })),
        diningOption,
        deliveryFeeTzs,
        feeRules,
      }),
    [items, feeRules]
  );

  const defaultQuote = useMemo(() => getOrderQuote('Delivery', 0), [getOrderQuote]);
  const totalItems = defaultQuote.itemCount;
  const subtotalTzs = defaultQuote.subtotalTzs;
  const deliveryFeeTzs = items.length > 0 ? defaultQuote.deliveryFeeTzs : 0;
  const serviceFeeTzs = items.length > 0 ? defaultQuote.serviceFeeTzs : 0;
  const totalBillTzs = items.length > 0 ? defaultQuote.totalTzs : 0;
  const estimatedTotalBillTzs = items.length > 0 ? subtotalTzs + serviceFeeTzs + (lowestDeliveryFeeTzs || 0) : 0;
  const pricingDisclaimer = t('cartChangedPricingDisclaimer');

  return (
    <CartContext.Provider
      value={{
        items, restaurantId, restaurantName, branchId, branchName, pricingDisclaimer,
        customerServiceFeeTzs: serviceFeeTzs, minimumOrderValueTzs, addToCart, removeFromCart,
        restoreCartLine, replaceCartLine, updateQuantity, clearCart, totalItems, subtotalTzs,
        deliveryFeeTzs, serviceFeeTzs, totalBillTzs, isCartOpen, setIsCartOpen, getOrderQuote,
        lowestDeliveryFeeTzs, deliveryPricingMode, supportsDelivery, estimatedTotalBillTzs,
        cartUpdatedNotice, clearCartUpdatedNotice, cartChanges, removedSoldOutItems, dismissCartChanges,
        appliedPromoCode, setAppliedPromoCode, selectedFulfillment, setSelectedFulfillment,
        wantsUtensils, setWantsUtensils, pendingNewCartPrompt, resolveNewCartPrompt, isHydrated,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used within a CartProvider');
  return context;
};
