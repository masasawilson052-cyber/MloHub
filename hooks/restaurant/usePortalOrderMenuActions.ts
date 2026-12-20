import { useState, useCallback, useRef } from 'react';
import { OrderPipelineService } from '../../services/OrderPipelineService';
import { RealtimeEventEngine } from '../../lib/realtime/eventEngine';
import { OrderStatus, MenuItem, MenuModifierGroup, RestaurantBranch } from '../../types/domain';
import { BranchPriceOverride } from '../../components/restaurant';
import { serverNow } from '../../utils/eatTime';
import { MenuRepository, BranchOperationsRepository, CustomMealRepository } from '../../repositories';
import { LazyPortalTab } from './usePortalLazyTabs';
import { translate } from '../../i18n/translate';

interface Params {
  restaurantId: string;
  selectedBranchId: string;
  branches: RestaurantBranch[];
  menuItems: MenuItem[];
  editingItem: MenuItem | null;
  customMealInvitations: any[];
  authUserId?: string;
  language?: 'en' | 'sw';
  acknowledgeOrder: (orderId: string) => void;
  loadRestaurantWorkspace: () => Promise<void>;
  applySingleOrderDelta?: (orderId: string) => Promise<void>;
  invalidateTab?: (tab: LazyPortalTab) => void;
  loadTab?: (tab: LazyPortalTab, force?: boolean) => Promise<void>;
  onCloseEditor: () => void;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function usePortalOrderMenuActions({
  restaurantId,
  selectedBranchId,
  branches,
  menuItems,
  editingItem,
  customMealInvitations,
  authUserId,
  language = 'en',
  acknowledgeOrder,
  loadRestaurantWorkspace,
  applySingleOrderDelta,
  invalidateTab,
  loadTab,
  onCloseEditor,
  showToast,
  t,
}: Params) {
  const [pendingOrderIds, setPendingOrderIds] = useState<Record<string, boolean>>({});
  const [failedOrderErrors, setFailedOrderErrors] = useState<Record<string, string>>({});
  const inFlightOrdersRef = useRef<Set<string>>(new Set());

  const runOrderTransition = useCallback(
    async (orderId: string, fn: () => Promise<void>, successToastKey: string, toastType: 'success' | 'info' = 'success') => {
      if (inFlightOrdersRef.current.has(orderId)) return; // Block double-tap
      inFlightOrdersRef.current.add(orderId);
      setPendingOrderIds((prev) => ({ ...prev, [orderId]: true }));
      setFailedOrderErrors((prev) => {
        if (!prev[orderId]) return prev;
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      try {
        await fn();
        if (applySingleOrderDelta) {
          await applySingleOrderDelta(orderId);
        } else {
          await loadRestaurantWorkspace();
        }
        if (successToastKey) showToast({ message: t(successToastKey), type: toastType });
      } catch (e: any) {
        // A code-protected delivery can only be finished from Deliveries (server code HANDOFF_CODE_REQUIRED).
        if (String(e?.message || '').includes('HANDOFF_CODE_REQUIRED')) {
          const handoffMsg = translate('portal.orders.handoffCodeRequired', language);
          setFailedOrderErrors((prev) => ({ ...prev, [orderId]: handoffMsg }));
          showToast({ message: handoffMsg, type: 'info' });
          return;
        }
        const msg = translate('portal.orders.notSentTryAgain', language);
        setFailedOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
        showToast({ message: e?.message || msg, type: 'error' });
      } finally {
        inFlightOrdersRef.current.delete(orderId);
        setPendingOrderIds((prev) => {
          const next = { ...prev };
          delete next[orderId];
          return next;
        });
      }
    },
    [applySingleOrderDelta, loadRestaurantWorkspace, showToast, t, language]
  );

  const handleAcceptOrder = useCallback(
    async (orderId: string, estimatedPrepMinutes: number) => {
      acknowledgeOrder(orderId);
      await runOrderTransition(
        orderId,
        () => OrderPipelineService.acceptOrder(orderId, estimatedPrepMinutes, restaurantId).then(() => undefined),
        'portalOrderAccepted',
        'success'
      );
    },
    [restaurantId, acknowledgeOrder, runOrderTransition]
  );

  const handleRejectOrder = useCallback(
    async (orderId: string, reason: string) => {
      acknowledgeOrder(orderId);
      await runOrderTransition(
        orderId,
        () => OrderPipelineService.rejectOrder(orderId, reason).then(() => undefined),
        'portalOrderRejected',
        'info'
      );
    },
    [acknowledgeOrder, runOrderTransition]
  );

  const handleAdvanceKitchenStatus = useCallback(
    async (orderId: string, nextStatus: OrderStatus) => {
      await runOrderTransition(
        orderId,
        () => OrderPipelineService.updateFulfillmentStatus(orderId, nextStatus).then(() => undefined),
        'portalOrderStatusUpdated',
        'success'
      );
    },
    [runOrderTransition]
  );

  const handleDelayOrder = useCallback(
    async (orderId: string, minutes: 5 | 10 | 15 | 30) => {
      await runOrderTransition(
        orderId,
        () => OrderPipelineService.delayOrder(orderId, minutes).then(() => undefined),
        '',
        'info'
      );
    },
    [runOrderTransition]
  );

  const handleSetBusyMode = useCallback(
    async (delayMinutes: number) => {
      const targetBranchId = selectedBranchId || branches[0]?.id;
      if (!targetBranchId) return;
      if (delayMinutes > 0) {
        await BranchOperationsRepository.setBranchOperationalMode(targetBranchId, 'BUSY', null, null, delayMinutes, 60);
      } else {
        await BranchOperationsRepository.setBranchOperationalMode(targetBranchId, 'OPEN', null, null, 0, 60);
      }
      await loadRestaurantWorkspace();
    },
    [selectedBranchId, branches, loadRestaurantWorkspace]
  );

  const handleToggleAvailability = useCallback(
    async (itemId: string, isAvailable: boolean) => {
      try {
        await MenuRepository.setAvailability(itemId, isAvailable);
        RealtimeEventEngine.publish('menu:updated', { restaurantId, data: { itemId, isAvailable } });
        await loadRestaurantWorkspace();
        showToast({ message: isAvailable ? t('portalDishAvailable') : t('portalDishSoldOut'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [restaurantId, loadRestaurantWorkspace, showToast, t]
  );

  const handleBulkSetAvailability = useCallback(
    async (itemIds: string[], isAvailable: boolean) => {
      try {
        await MenuRepository.bulkSetAvailability(itemIds, isAvailable);
        RealtimeEventEngine.publish('menu:updated', { restaurantId, data: { bulk: true, isAvailable } });
        await loadRestaurantWorkspace();
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [restaurantId, loadRestaurantWorkspace, showToast, t]
  );

  const handleVerifyFullMenu = useCallback(async () => {
    try {
      const now = new Date().toISOString();
      for (const item of menuItems) {
        await MenuRepository.updateItem(item.id, { updatedAt: now });
      }
      RealtimeEventEngine.publish('menu:updated', { restaurantId, data: { verifiedAt: now } });
      await loadRestaurantWorkspace();
      showToast({ message: t('portalMenuVerified'), type: 'success' });
    } catch (e: any) {
      showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
    }
  }, [restaurantId, menuItems, loadRestaurantWorkspace, showToast, t]);

  const handleVerifySingleDish = useCallback(
    async (itemId: string) => {
      try {
        const item = menuItems.find((m) => m.id === itemId);
        if (item) {
          await MenuRepository.verifyPrice(itemId, item.priceTzs, authUserId || 'staff');
          RealtimeEventEngine.publish('menu:updated', {
            restaurantId,
            data: { itemId, verifiedAt: new Date().toISOString() },
          });
          await loadRestaurantWorkspace();
          showToast({ message: t('portalMenuVerified'), type: 'success' });
        }
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [restaurantId, authUserId, menuItems, loadRestaurantWorkspace, showToast, t]
  );

  const handleSaveMenuItem = useCallback(
    async (
      savedItem: Partial<MenuItem>,
      overrides?: BranchPriceOverride[],
      modifiers?: MenuModifierGroup[],
      options?: { confirmLargePriceChange?: boolean }
    ) => {
      try {
        let targetItemId: string;
        if (editingItem) {
          targetItemId = editingItem.id;
          const nextPrice = savedItem.priceTzs ?? savedItem.basePrice;
          const currentPrice = editingItem.priceTzs ?? editingItem.basePrice;
          if (nextPrice !== undefined && nextPrice !== currentPrice) {
            await MenuRepository.updateItemBasePriceSecure(
              editingItem.id,
              nextPrice,
              Boolean(options?.confirmLargePriceChange)
            );
          }
          const { priceTzs: _p, basePrice: _bp, ...nonPriceUpdates } = savedItem;
          await MenuRepository.updateItem(editingItem.id, nonPriceUpdates);
        } else {
          const created = await MenuRepository.createItem({ ...savedItem, restaurantId });
          targetItemId = created.id;
        }
        if (overrides && overrides.length > 0) {
          for (const ov of overrides) {
            if (ov.customPriceTzs !== undefined) {
              await MenuRepository.setBranchPrice(ov.branchId, targetItemId, ov.customPriceTzs);
            }
          }
        }
        if (modifiers && modifiers.length > 0) {
          await MenuRepository.replaceModifiersForItem(targetItemId, modifiers);
        }
        RealtimeEventEngine.publish('menu:updated', { restaurantId });
        await loadRestaurantWorkspace();
        onCloseEditor();
        showToast({ message: t('portalMenuSaved'), type: 'success' });
      } catch (e: any) {
        if (!String(e?.message || '').includes('LARGE_PRICE_CHANGE_CONFIRMATION_REQUIRED')) {
          showToast({ message: e?.message || t('portalMenuSaveFailed'), type: 'error' });
        }
        throw e;
      }
    },
    [restaurantId, editingItem, loadRestaurantWorkspace, onCloseEditor, showToast, t]
  );

  const handleArchiveDish = useCallback(
    async (itemId: string) => {
      try {
        await MenuRepository.archiveItem(itemId);
        RealtimeEventEngine.publish('menu:updated', { restaurantId });
        await loadRestaurantWorkspace();
        showToast({ message: t('portalMenuArchived'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [restaurantId, loadRestaurantWorkspace, showToast, t]
  );

  const handleAddCategory = useCallback(
    async (nameEn: string, nameSw?: string) => {
      try {
        await MenuRepository.createCategory({ restaurantId, nameEn, nameSw });
        await loadRestaurantWorkspace();
        showToast({ message: t('portalCategoryAdded'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [restaurantId, loadRestaurantWorkspace, showToast, t]
  );

  const handleArchiveCategory = useCallback(
    async (categoryId: string) => {
      try {
        await MenuRepository.archiveCategory(categoryId);
        await loadRestaurantWorkspace();
        showToast({ message: t('portalCategoryDeleted'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [loadRestaurantWorkspace, showToast, t]
  );

  const handleSubmitCustomQuote = useCallback(
    async (requestId: string, quote: { priceTzs: number; deliveryFeeTzs?: number; prepMinutes: number; message?: string }) => {
      const targetInv = customMealInvitations.find((inv: any) => inv.request?.id === requestId);
      const mealTitle = targetInv?.request?.dishName || targetInv?.request?.title || 'Custom Meal Preparation';
      await CustomMealRepository.submitStructuredQuote({
        requestId,
        restaurantId,
        branchId: selectedBranchId || undefined,
        items: [{ name: mealTitle, quantity: 1, unitPriceTzs: quote.priceTzs }],
        deliveryFeeTzs: quote.deliveryFeeTzs || 0,
        estimatedPrepMinutes: quote.prepMinutes,
        promisedReadyAt: new Date(serverNow() + quote.prepMinutes * 60 * 1000).toISOString(),
        fulfillmentMode: (targetInv?.request?.fulfillmentMode as any) || 'PICKUP',
        restaurantNote: quote.message,
        dietaryAcknowledged: true,
        allergyAcknowledged: true,
        validUntil: new Date(serverNow() + 24 * 3600 * 1000).toISOString(),
      });
      await loadRestaurantWorkspace();
    },
    [customMealInvitations, restaurantId, selectedBranchId, loadRestaurantWorkspace]
  );

  const handleWithdrawCustomQuote = useCallback(
    async (requestId: string) => {
      await CustomMealRepository.declineInvitation(requestId, restaurantId, 'TOO_BUSY', 'Quote withdrawn by kitchen.');
      await loadRestaurantWorkspace();
    },
    [restaurantId, loadRestaurantWorkspace]
  );

  return {
    pendingOrderIds,
    failedOrderErrors,
    handleAcceptOrder,
    handleRejectOrder,
    handleAdvanceKitchenStatus,
    handleDelayOrder,
    handleSetBusyMode,
    handleToggleAvailability,
    handleBulkSetAvailability,
    handleVerifyFullMenu,
    handleVerifySingleDish,
    handleSaveMenuItem,
    handleArchiveDish,
    handleAddCategory,
    handleArchiveCategory,
    handleSubmitCustomQuote,
    handleWithdrawCustomQuote,
  };
}
