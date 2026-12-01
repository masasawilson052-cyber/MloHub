import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { Order } from '../../types/domain';
import { ReviewRepository } from '../../repositories/reviews.repository';
import {
  findOrderEligibleForRatingPrompt,
  loadHandledRatingOrderIds,
  markRatingOrderHandled,
} from '../../services/reviews/ratingTags';
import { OrderRatingSheet } from './OrderRatingSheet';
import { OrderHelpModal } from './help/OrderHelpModal';

/**
 * Mounted inside the customer tabs layout.
 * Shows the post-completion rating bottom sheet ONCE per completed order
 * the first time the customer opens the app within 48 hours of completion.
 */
export const CompletedOrderRatingHost: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const { allOrders, isLoading } = useActiveOrders();
  const [promptOrder, setPromptOrder] = useState<Order | null>(null);
  const [helpOrder, setHelpOrder] = useState<Order | null>(null);
  const checkedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuthenticated || !user?.id || isLoading || promptOrder) return;

    let cancelled = false;
    (async () => {
      const handled = await loadHandledRatingOrderIds(user.id);
      const combinedSkip = new Set<string>([...handled, ...checkedRef.current]);
      const candidate = findOrderEligibleForRatingPrompt(allOrders, combinedSkip);
      if (!candidate || cancelled) return;

      checkedRef.current.add(candidate.id);
      try {
        const eligibility = await ReviewRepository.getEligibility(
          candidate.customMealRequestId ? 'CUSTOM_MEAL' : 'ORDER',
          candidate.customMealRequestId || candidate.id
        );
        if (cancelled) return;
        if (eligibility.eligible) {
          setPromptOrder(candidate);
        } else if (eligibility.existingReviewId) {
          await markRatingOrderHandled(user.id, candidate.id);
        }
      } catch {
        // Non-blocking: don't disturb the user if eligibility lookup fails offline
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.id, allOrders, isLoading, promptOrder]);

  if (!isAuthenticated || !user?.id) return null;

  const handleDismiss = async () => {
    if (promptOrder && user?.id) {
      await markRatingOrderHandled(user.id, promptOrder.id);
    }
    setPromptOrder(null);
  };

  const handleSubmitted = async (orderId: string) => {
    if (user?.id) {
      await markRatingOrderHandled(user.id, orderId);
    }
    setPromptOrder(null);
  };

  return (
    <>
      <OrderRatingSheet
        order={promptOrder}
        visible={Boolean(promptOrder)}
        onDismissNotNow={handleDismiss}
        onSubmitted={handleSubmitted}
        onOpenHelp={(ord) => setHelpOrder(ord)}
      />
      {helpOrder ? (
        <OrderHelpModal
          visible={Boolean(helpOrder)}
          onClose={() => setHelpOrder(null)}
          order={{
            id: helpOrder.id,
            orderNumber: helpOrder.orderNumber,
            restaurantName: helpOrder.restaurantName,
            subtotalTzs: helpOrder.subtotalTzs,
            totalTzs: helpOrder.totalTzs,
            items: helpOrder.items as any,
            userId: user.id,
          }}
          userId={user.id}
        />
      ) : null}
    </>
  );
};
