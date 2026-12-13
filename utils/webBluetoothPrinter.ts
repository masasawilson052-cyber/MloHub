import { Platform } from 'react-native';
import {
  buildKitchenTicketHtml,
  buildKitchenTicketEscPos,
  KitchenTicketInput,
  KitchenTicketOptions,
} from './kitchenTicketBuilder';

// Common BLE GATT print service UUIDs used by 58mm/80mm BLE thermal printers
const BLE_PRINT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

export function isWebBluetoothSupported(): boolean {
  if (Platform.OS !== 'web') return false;
  return typeof navigator !== 'undefined' && Boolean((navigator as any).bluetooth);
}

export async function printEscPosOverBle(bytes: Uint8Array): Promise<void> {
  if (!isWebBluetoothSupported()) {
    throw new Error('Web Bluetooth BLE is only supported in Chrome on Android/Desktop.');
  }
  const bt = (navigator as any).bluetooth;
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINT_SERVICES,
  });
  const server = await device.gatt.connect();
  let characteristic: any = null;
  for (const svcUuid of BLE_PRINT_SERVICES) {
    try {
      const svc = await server.getPrimaryService(svcUuid);
      const chars = await svc.getCharacteristics();
      characteristic = chars.find((c: any) => c.properties?.write || c.properties?.writeWithoutResponse);
      if (characteristic) break;
    } catch {
      // Try next common BLE thermal service UUID
    }
  }
  if (!characteristic) {
    throw new Error('No writable BLE print characteristic found. Classic Bluetooth (SPP) printers require the MloHub Partner app.');
  }
  const CHUNK_SIZE = 100;
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.slice(i, i + CHUNK_SIZE);
    if (characteristic.properties?.writeWithoutResponse) {
      await characteristic.writeValueWithoutResponse(slice);
    } else {
      await characteristic.writeValue(slice);
    }
  }
}

export function printTicketInBrowser(ticket: KitchenTicketInput, options: KitchenTicketOptions): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const html = buildKitchenTicketHtml(ticket, options);
  const w = window.open('', '_blank', 'width=360,height=640');
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => {
    w.print();
  }, 150);
}

export async function printKitchenTicketUnified(
  ticket: KitchenTicketInput,
  options: KitchenTicketOptions & { printerMode?: 'BROWSER' | 'BLE' }
): Promise<void> {
  if (options.printerMode === 'BLE' && isWebBluetoothSupported()) {
    const bytes = buildKitchenTicketEscPos(ticket, options);
    await printEscPosOverBle(bytes);
    return;
  }
  printTicketInBrowser(ticket, options);
}
