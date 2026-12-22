import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useCart } from '@/context/CartContext';
import { FloatingCartButton } from '@/components/cart/FloatingCartButton';
import { CartDrawer } from '@/components/cart/CartDrawer';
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
  const { isCartOpen, setIsCartOpen, totalItems } = useCart();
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
      <CartDrawer
        visible={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onProceedToCheckout={() => {
          setIsCartOpen(false);
          setIsOrderReviewOpen(true);
        }}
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
