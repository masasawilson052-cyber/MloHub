import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useCart } from '@/context/CartContext';
import { FloatingCartButton } from '@/components/cart/FloatingCartButton';
import { CartPeekSheet } from '@/components/cart/CartPeekSheet';
import { NewCartConfirmSheet } from '@/components/cart/NewCartConfirmSheet';
import { OrderReviewModal } from '@/components/checkout/OrderReviewModal';
import { useOptionalTabBarAccessory } from '@/components/navigation/TabBarAccessoryContext';

export interface CustomerCartHostProps {
  showWhenEmpty?: boolean;
  hideFloatingButton?: boolean;
  bottomOffset?: number;
  isVerifiedRestaurant?: boolean;
  onOrderSuccess?: (orderId: string) => void;
}

export const CustomerCartHost: React.FC<CustomerCartHostProps> = ({
  showWhenEmpty = true,
  hideFloatingButton = false,
  bottomOffset,
  isVerifiedRestaurant = false,
  onOrderSuccess,
}) => {
  const router = useRouter();
  const {
    isCartOpen,
    setIsCartOpen,
    totalItems,
    pendingNewCartPrompt,
    resolveNewCartPrompt,
  } = useCart();
  const [isOrderReviewOpen, setIsOrderReviewOpen] = useState(false);
  const accessoryCtx = useOptionalTabBarAccessory();
  const setAccessory = accessoryCtx?.setAccessory;

  const useAccessorySlot = Boolean(setAccessory) && bottomOffset === undefined;
  const shouldShowButton = !hideFloatingButton && (totalItems > 0 || showWhenEmpty);

  useEffect(() => {
    if (!useAccessorySlot || !setAccessory) return;
    if (shouldShowButton) {
      setAccessory(
        <FloatingCartButton showWhenEmpty={showWhenEmpty} inlineInAccessory />,
        64
      );
    } else {
      setAccessory(null, 0);
    }
    return () => {
      setAccessory(null, 0);
    };
  }, [useAccessorySlot, setAccessory, shouldShowButton, showWhenEmpty]);

  return (
    <>
      {!useAccessorySlot && !hideFloatingButton ? (
        <FloatingCartButton
          showWhenEmpty={showWhenEmpty}
          bottomOffset={bottomOffset}
        />
      ) : null}
      <CartPeekSheet
        visible={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onOpenFullCart={() => {
          setIsCartOpen(false);
          router.push('/cart' as any);
        }}
        onProceedToCheckout={() => {
          setIsCartOpen(false);
          setIsOrderReviewOpen(true);
        }}
      />
      <NewCartConfirmSheet
        visible={Boolean(pendingNewCartPrompt)}
        prompt={pendingNewCartPrompt}
        onConfirmNewCart={() => resolveNewCartPrompt(true)}
        onKeepCurrentCart={() => resolveNewCartPrompt(false)}
      />
      <OrderReviewModal
        visible={isOrderReviewOpen}
        onClose={() => setIsOrderReviewOpen(false)}
        isVerifiedRestaurant={isVerifiedRestaurant}
        onOrderConfirmed={(orderId) => {
          setIsOrderReviewOpen(false);
          if (onOrderSuccess) {
            onOrderSuccess(orderId);
          } else {
            router.push(`/(tabs)/orders?highlight=${encodeURIComponent(orderId)}` as any);
          }
        }}
      />
    </>
  );
};
