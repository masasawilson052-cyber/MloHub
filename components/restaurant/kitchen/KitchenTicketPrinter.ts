import { log } from '../../../lib/log';
import { Platform } from 'react-native';
import { Order } from '../../../types/domain';
import { authStorage } from '../../../lib/authStorage';
import {
  buildKitchenTicketHtml,
  formatTicketTimeEat,
  getTicketShortCode,
} from '../../../utils/kitchenTicketHtml';

export { buildKitchenTicketHtml, formatTicketTimeEat, getTicketShortCode };

const AUTO_PRINT_STORAGE_KEY = 'mlohub_kitchen_auto_print_enabled';

export async function printKitchenTicket(
  order: Order,
  restaurantName: string,
  language: 'en' | 'sw' = 'en'
): Promise<boolean> {
  const html = buildKitchenTicketHtml(order, restaurantName, language);

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return new Promise<boolean>((resolve) => {
      try {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '80mm';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.setAttribute('aria-hidden', 'true');
        document.body.appendChild(iframe);

        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc || !iframe.contentWindow) {
          iframe.remove();
          resolve(false);
          return;
        }
        doc.open();
        doc.write(html);
        doc.close();

        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } finally {
            setTimeout(() => iframe.remove(), 1200);
            resolve(true);
          }
        }, 180);
      } catch {
        resolve(false);
      }
    });
  }

  try {
    const Print = require('expo-print');
    if (Print?.printAsync) {
      await Print.printAsync({ html });
      return true;
    }
  } catch (err) {
    log.warn('[KitchenTicketPrinter] Print error:', err);
  }
  return false;
}

export async function getAutoPrintEnabled(): Promise<boolean> {
  try {
    const val = await authStorage.getItem(AUTO_PRINT_STORAGE_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export async function setAutoPrintEnabled(enabled: boolean): Promise<void> {
  try {
    await authStorage.setItem(AUTO_PRINT_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}
