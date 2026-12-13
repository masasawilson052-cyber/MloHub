import React from 'react';
import { MenuItem } from '../../../types/domain';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { SoldOutDurationSheet } from './SoldOutDurationSheet';
import { BulkPriceUpdateModal } from './BulkPriceUpdateModal';
import { MenuOperationsRepository } from '../../../repositories/menuOperations.repository';

interface Props {
  branchId?: string;
  items: MenuItem[];
  selectedItemIds: string[];
  soldOutTarget: MenuItem | null;
  pendingArchiveDish: MenuItem | null;
  bulkPriceOpen: boolean;
  savingBulkPrices: boolean;
  language: 'en' | 'sw';
  onCloseSoldOut: () => void;
  onCancelArchive: () => void;
  onConfirmArchive: (dishId: string) => Promise<void>;
  onCloseBulkPrice: () => void;
  onSetSavingBulkPrices: (v: boolean) => void;
  onClearSelection: () => void;
  onReload?: () => Promise<void>;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'info' | 'warning' }) => void;
  t: (key: string) => string;
}

export const MenuOperationsModals: React.FC<Props> = ({
  branchId,
  items,
  selectedItemIds,
  soldOutTarget,
  pendingArchiveDish,
  bulkPriceOpen,
  savingBulkPrices,
  language,
  onCloseSoldOut,
  onCancelArchive,
  onConfirmArchive,
  onCloseBulkPrice,
  onSetSavingBulkPrices,
  onClearSelection,
  onReload,
  showToast,
  t,
}) => (
  <>
    <SoldOutDurationSheet
      visible={Boolean(soldOutTarget)}
      dishName={soldOutTarget ? (soldOutTarget.nameEn || soldOutTarget.name) : ''}
      isCurrentlyAvailable={Boolean(soldOutTarget?.isAvailable)}
      language={language}
      onClose={onCloseSoldOut}
      onSelectMode={async (mode) => {
        const target = soldOutTarget;
        onCloseSoldOut();
        if (!target || !branchId) return;
        try {
          await MenuOperationsRepository.setItemSoldOutWithDuration(branchId, target.id, mode);
          showToast({ message: mode === 'AVAILABLE' ? t('portalDishAvailable') : t('portalDishSoldOut'), type: 'success' });
          if (onReload) await onReload();
        } catch (err: any) {
          showToast({ message: err?.message || t('portalErrorTitle'), type: 'error' });
        }
      }}
    />

    <BulkPriceUpdateModal
      visible={bulkPriceOpen}
      items={items.filter((i) => selectedItemIds.includes(i.id))}
      language={language}
      isSaving={savingBulkPrices}
      onClose={onCloseBulkPrice}
      onConfirmSave={async (changes) => {
        if (!branchId) return;
        onSetSavingBulkPrices(true);
        try {
          await MenuOperationsRepository.bulkUpdateMenuPricesAudited(branchId, changes);
          onCloseBulkPrice();
          onClearSelection();
          showToast({ message: t('portalSettingsSaved'), type: 'success' });
          if (onReload) await onReload();
        } catch (err: any) {
          showToast({ message: err?.message || t('portalErrorTitle'), type: 'error' });
        } finally {
          onSetSavingBulkPrices(false);
        }
      }}
    />

    <ConfirmSheet
      visible={Boolean(pendingArchiveDish)}
      title={t('portalMenuArchiveTitle')}
      message={t('portalMenuArchiveMsg')}
      confirmLabel={t('portalArchive')}
      cancelLabel={t('portalCancel')}
      confirmVariant="danger"
      onCancel={onCancelArchive}
      onConfirm={() => {
        const target = pendingArchiveDish;
        onCancelArchive();
        if (target) void onConfirmArchive(target.id);
      }}
    />
  </>
);
