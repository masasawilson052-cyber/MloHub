import React, { useCallback, useMemo } from 'react';
import { useRouter } from 'expo-router';
import { HomeFeedData, HomeOrderAgainItem } from '../../types/discoveryFeed';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { useActiveBranchOffers } from '../../hooks/useActiveBranchOffers';
import { executeOrderAgain } from '../../services/cart/reorderOrder';
import { pickLocalized } from '../../i18n/translate';
import { OrderAgainRow } from './OrderAgainRow';
import { OffersNearYouRow } from './OffersNearYouRow';
import { DishRailRow } from './DishRailRow';

interface HomeSmartRailsProps {
  data: HomeFeedData | null | undefined;
  isLoading: boolean;
}

export const HomeSmartRails: React.FC<HomeSmartRailsProps> = ({ data, isLoading }) => {
  const router = useRouter();
  const { language } = useLanguage();
  const { addToCart } = useCart();
  const { showToast } = useToast();

  const branchIds = useMemo(() => {
    if (!data) return [];
    const ids: string[] = [];
    for (const r of data.offersNearYou || []) ids.push(r.branchId);
    for (const d of data.rightNowDishes || []) ids.push(d.branchId);
    for (const d of data.under5000Dishes || []) ids.push(d.branchId);
    return ids;
  }, [data]);

  const offersByBranch = useActiveBranchOffers(branchIds);

  const handleReorder = useCallback(
    async (ord: HomeOrderAgainItem) => {
      const res = await executeOrderAgain({
        order: {
          id: ord.orderId,
          orderNumber: ord.orderNumber,
          restaurantId: ord.restaurantId,
          restaurantName: ord.restaurantName,
          branchId: ord.branchId,
          totalTzs: ord.totalTzs,
          items: ord.items.map((it) => ({
            id: it.menuItemId,
            menuItemId: it.menuItemId,
            itemName: it.itemName,
            quantity: it.quantity,
            unitPriceTzs: 0,
            totalPriceTzs: 0,
          })),
        } as any,
        addToCart: addToCart as any,
      });

      if (res.status === 'SUCCESS') {
        showToast(
          pickLocalized(language, 'Added to cart', 'Imeongezwa kwenye kikapu'),
          'success',
        );
        router.push(`/restaurant/${ord.restaurantId}` as any);
      } else {
        showToast(
          pickLocalized(language, 'Some items are currently unavailable', 'Baadhi ya vyakula havipatikani kwa sasa'),
          'error',
        );
        router.push(`/restaurant/${ord.restaurantId}` as any);
      }
    },
    [addToCart, language, router, showToast],
  );

  if (isLoading || !data) return null;

  return (
    <>
      <OrderAgainRow orders={data.orderAgain || []} onReorder={handleReorder} />
      <OffersNearYouRow
        restaurants={data.offersNearYou || []}
        offersByBranch={offersByBranch}
        onSelectRestaurant={(restId) => router.push(`/restaurant/${restId}` as any)}
      />
      <DishRailRow
        railName="right_now"
        title={pickLocalized(language, 'Right now', 'Sasa hivi')}
        subtitle={pickLocalized(language, 'Dishes served for this time of day', 'Vyakula vinavyofaa kwa muda huu')}
        dishes={data.rightNowDishes || []}
        offersByBranch={offersByBranch}
        onSelectDish={(dish) => router.push(`/restaurant/${dish.restaurantId}` as any)}
      />
      <DishRailRow
        railName="under_5000"
        title={pickLocalized(language, 'Under TZS 5,000', 'Chini ya TZS 5,000')}
        subtitle={pickLocalized(language, 'Affordable meals near you', 'Chaguo nafuu karibu nawe')}
        dishes={data.under5000Dishes || []}
        offersByBranch={offersByBranch}
        onSelectDish={(dish) => router.push(`/restaurant/${dish.restaurantId}` as any)}
      />
    </>
  );
};
