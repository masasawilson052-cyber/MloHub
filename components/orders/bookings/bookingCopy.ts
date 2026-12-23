import { formatTzs } from '../../../utils/format';
import { TableBookingItem } from '../list/UpcomingTableCard';

export function buildCancelBookingCopy(
  booking: Pick<TableBookingItem, 'isDepositPaid' | 'depositAmountTzs'> | null,
  t: (_key: string, _params?: Record<string, string | number | null | undefined>) => string
): string {
  const hasPaidDeposit = Boolean(
    booking?.isDepositPaid && (booking?.depositAmountTzs || 0) > 0
  );
  if (hasPaidDeposit && booking?.depositAmountTzs) {
    return t('bookingCancelManualReviewBody', { amount: formatTzs(booking.depositAmountTzs) });
  }
  return t('bookingCancelPlainBody');
}
