import { Order } from '../types/domain';

export function filterBranchPaidPendingOrders(
  orders: Order[],
  selectedBranchId?: string
): Order[] {
  return orders.filter((order) => {
    if (order.status !== 'PENDING') return false;
    if (order.paymentStatus !== 'SUCCESS') return false;
    if (selectedBranchId && order.branchId && order.branchId !== selectedBranchId) {
      return false;
    }
    return true;
  });
}
