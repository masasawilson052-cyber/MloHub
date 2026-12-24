import React, { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useCart } from '@/context/CartContext';
import { FloatingCartButton } from '@/components/cart/FloatingCartButton';
import { CartPeekSheet } from '@/components/cart/CartPeekSheet';
import { NewCartConfirmSheet } from '@/components/cart/NewCartConfirmSheet';
import { useOptionalTabBarAccessory } from '@/components/navigation/TabBarAccessoryContext';

export interface CustomerCartHostProps {
  showWhenEmpty?: boolean;
  hideFloatingButton?: boolean;
  bottomOffset?: number;
  isVerifiedRestaurant?: boolean;
  onOrderSuccess?: (_orderId: string) => void;
}

export const CustomerCartHost: React.FC<CustomerCartHostProps> = ({
  hideFloatingButton = false,
  bottomOffset,
}) => {
  const router = useRouter();
  const {
    isCartOpen,
    setIsCartOpen,
    totalItems,
    pendingNewCartPrompt,
    resolveNewCartPrompt,
  } = useCart();
  const accessoryCtx = useOptionalTabBarAccessory();
  const setAccessory = accessoryCtx?.setAccessory;

  const useAccessorySlot = Boolean(setAccessory) && bottomOffset === undefined;
  const shouldShowButton = !hideFloatingButton && totalItems > 0;

  useEffect(() => {
    if (!useAccessorySlot || !setAccessory) return;
    if (shouldShowButton) {
      setAccessory(
        <FloatingCartButton inlineInAccessory />,
        56
      );
    } else {
      setAccessory(null, 0);
    }
    return () => {
      setAccessory(null, 0);
    };
  }, [useAccessorySlot, setAccessory, shouldShowButton]);

  return (
    <>
      {!useAccessorySlot && shouldShowButton ? (
        <FloatingCartButton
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
          router.push('/checkout' as any);
        }}
      />
      <NewCartConfirmSheet
        visible={Boolean(pendingNewCartPrompt)}
        prompt={pendingNewCartPrompt}
        onConfirmNewCart={() => resolveNewCartPrompt(true)}
        onKeepCurrentCart={() => resolveNewCartPrompt(false)}
      />
    </>
  );
};
