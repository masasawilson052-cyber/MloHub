import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { TableBookingItem } from '../list/UpcomingTableCard';
import { buildCancelBookingCopy } from './bookingCopy';

export { buildCancelBookingCopy };

export interface CancelBookingSheetProps {
  visible: boolean;
  booking: TableBookingItem | null;
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const CancelBookingSheet: React.FC<CancelBookingSheetProps> = ({
  visible,
  booking,
  isLoading,
  onConfirm,
  onCancel,
}) => {
  const { t } = useLanguage();

  return (
    <ConfirmSheet
      visible={visible}
      title={t('bookingCancelConfirmTitle')}
      message={buildCancelBookingCopy(booking, t)}
      confirmLabel={t('bookingCancelBtn')}
      cancelLabel={t('commonGoBack')}
      confirmVariant="danger"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
};
