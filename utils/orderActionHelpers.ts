import { Order, OrderStatus } from '../types/domain';
import { translate } from '../i18n/translate';

export interface NextOrderAction {
  nextStatus: OrderStatus;
  label: string;
  icon: string;
  tone: 'primary' | 'success' | 'info';
}

export function getNextActionForOrder(
  order: Order,
  language: 'en' | 'sw'
): NextOrderAction | null {
  if (order.status === 'ACCEPTED') {
    return {
      nextStatus: 'PREPARING',
      label: translate('portal.actionBar.startCooking', language),
      icon: 'flame-outline',
      tone: 'primary',
    };
  }
  if (order.status === 'PREPARING') {
    return {
      nextStatus: 'READY',
      label: translate('portal.actionBar.markReady', language),
      icon: 'checkmark-circle-outline',
      tone: 'success',
    };
  }
  if (order.status === 'READY') {
    const type = order.fulfillmentType || 'Delivery';
    if (type === 'Delivery') {
      return {
        nextStatus: 'OUT_FOR_DELIVERY',
        label: translate('portal.actionBar.outForDelivery', language),
        icon: 'bicycle-outline',
        tone: 'info',
      };
    }
    if (type === 'Dine-In' || (type as string) === 'Dine-in') {
      return {
        nextStatus: 'COMPLETED',
        label: translate('portal.actionBar.served', language),
        icon: 'restaurant-outline',
        tone: 'success',
      };
    }
    return {
      nextStatus: 'COMPLETED',
      label: translate('portal.actionBar.pickedUp', language),
      icon: 'bag-check-outline',
      tone: 'success',
    };
  }
  if (order.status === 'OUT_FOR_DELIVERY') {
    return {
      nextStatus: 'COMPLETED',
      label: translate('portal.actionBar.delivered', language),
      icon: 'checkmark-done-outline',
      tone: 'success',
    };
  }
  return null;
}
