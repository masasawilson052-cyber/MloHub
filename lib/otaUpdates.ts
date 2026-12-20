import { getAppPlatformVariant } from './appVariant';

export interface OtaAboutInfo {
  appVersion: string;
  runtimeVersion: string;
  updateId: string;
  channel: string;
}

let kitchenOpenOrders = 0;
let pendingUpdateFetched = false;

export function setKitchenOpenOrderCount(count: number): void {
  kitchenOpenOrders = Math.max(0, Math.floor(count));
}

export function getKitchenOpenOrderCount(): number {
  return kitchenOpenOrders;
}

export function isKitchenIdle(): boolean {
  return kitchenOpenOrders === 0;
}

export function shouldApplyOtaUpdate(params: {
  variant: string;
  kitchenOpenOrderCount: number;
  hasPendingUpdate: boolean;
}): boolean {
  if (!params.hasPendingUpdate) return false;
  if (params.variant === 'partner' && params.kitchenOpenOrderCount > 0) {
    return false;
  }
  return true;
}

export function getOtaAboutInfo(): OtaAboutInfo {
  let appVersion = '1.0.0';
  let runtimeVersion = '1.0.0';
  let updateId = 'embedded';
  let channel = 'default';

  try {
    const Constants = require('expo-constants').default;
    if (Constants?.expoConfig?.version) {
      appVersion = String(Constants.expoConfig.version);
    }
  } catch {
    // Ignore in Node/test
  }

  try {
    const Updates = require('expo-updates');
    if (Updates?.runtimeVersion) runtimeVersion = String(Updates.runtimeVersion);
    if (Updates?.updateId) updateId = String(Updates.updateId);
    if (Updates?.channel) channel = String(Updates.channel);
  } catch {
    // Ignore in Node/test or web
  }

  return { appVersion, runtimeVersion, updateId, channel };
}

export async function checkAndDownloadOtaUpdate(): Promise<boolean> {
  try {
    const { Platform } = require('react-native');
    if (Platform.OS === 'web') return false;
    const Updates = require('expo-updates');
    if (!Updates?.isEnabled) return false;

    const check = await Updates.checkForUpdateAsync();
    if (!check?.isAvailable) return false;

    const fetched = await Updates.fetchUpdateAsync();
    if (fetched?.isNew) {
      pendingUpdateFetched = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function applyPendingOtaIfSafe(): Promise<boolean> {
  const variant = getAppPlatformVariant();
  if (
    !shouldApplyOtaUpdate({
      variant,
      kitchenOpenOrderCount: kitchenOpenOrders,
      hasPendingUpdate: pendingUpdateFetched,
    })
  ) {
    return false;
  }
  try {
    const Updates = require('expo-updates');
    if (typeof Updates?.reloadAsync === 'function') {
      await Updates.reloadAsync();
      return true;
    }
  } catch {
    // Ignore if reload unavailable
  }
  return false;
}
