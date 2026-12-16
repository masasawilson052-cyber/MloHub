import * as fs from 'fs';
import * as path from 'path';
import { sanitizeNotificationUrl } from '../utils/notificationRouting';
import {
  setActiveOrderNumber,
  getActiveOrderNumber,
  subscribeActiveOrderRefresh,
  notifyActiveOrderRefresh,
} from '../utils/activeOrderScreen';
import { executeSignOutCleanup, performSignOut } from '../utils/signOutCleanupLogic';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/translate';

export async function runP61PushChannelsAndRoutingSuite(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      passed++;
    } else {
      failed++;
      console.error(`  FAIL [P6-1]: ${label}`);
    }
  };

  console.log('\n--- Running Prompt P6-1: Push Registration, Channels, Routing & Sign-Out Suite ---');

  // 1. URL allowlist & secret stripping
  assert(sanitizeNotificationUrl('/o/MLO-123') === '/o/MLO-123', 'Allows /o/<number>');
  assert(
    sanitizeNotificationUrl('/restaurant-portal?order=MLO-9&token=secret123&tab=orders') ===
      '/restaurant-portal?order=MLO-9&tab=orders',
    'Keeps only order/tab/case query params and strips token',
  );
  assert(sanitizeNotificationUrl('/admin?case=SC-2026-000001') === '/admin?case=SC-2026-000001', 'Allows case param');
  assert(sanitizeNotificationUrl('https://evil.example/phish') === '/notifications', 'Rejects external URL');
  assert(sanitizeNotificationUrl('/unknown/path') === '/notifications', 'Falls back to /notifications on unknown path');

  // 2. Active order foreground suppression & refresh
  let refreshedOrder = '';
  const unsub = subscribeActiveOrderRefresh((num) => {
    refreshedOrder = num;
  });
  setActiveOrderNumber('#MLO-555');
  assert(getActiveOrderNumber() === 'MLO-555', 'Normalizes active order number');
  notifyActiveOrderRefresh('#MLO-555');
  assert(refreshedOrder === 'MLO-555', 'Notifies active order screen listener');
  setActiveOrderNumber(null);
  unsub();

  // 3. Sign-out cleanup runs deactivateDevice (even if it fails, others still run)
  const calls: string[] = [];
  await executeSignOutCleanup({
    deactivateDevice: async () => {
      calls.push('deactivate');
      throw new Error('offline');
    },
    deleteWebSubscription: async () => {
      calls.push('web');
    },
    dismissAllNotifications: async () => {
      calls.push('dismiss');
    },
    clearBadge: async () => {
      calls.push('badge');
    },
    endLiveActivities: async () => {
      calls.push('live');
    },
  });
  assert(
    calls.includes('deactivate') &&
      calls.includes('web') &&
      calls.includes('dismiss') &&
      calls.includes('badge') &&
      calls.includes('live'),
    'runSignOutCleanup runs all cleanup steps even when offline',
  );

  // 4. Push service wiring: projectId, 6 channels, clearLastNotificationResponseAsync, register_device_secure
  const pushSvc = fs.readFileSync(path.join(process.cwd(), 'services', 'pushNotifications.service.ts'), 'utf8');
  assert(
    pushSvc.includes('register_device_secure') &&
      pushSvc.includes('getEasProjectId') &&
      pushSvc.includes('addPushTokenListener') &&
      pushSvc.includes('clearLastNotificationResponseAsync'),
    'pushNotifications.service uses register_device_secure, projectId, token listener, and cold-start clear',
  );
  assert(
    pushSvc.includes("'orders'") &&
      pushSvc.includes("'kitchen'") &&
      pushSvc.includes("'payments'") &&
      pushSvc.includes("'reservations'") &&
      pushSvc.includes("'staff'") &&
      pushSvc.includes("'promotions'") &&
      pushSvc.includes('new-order-chime.wav'),
    'pushNotifications.service defines all 6 Android channels + kitchen chime',
  );

  // 5. Channel parity against SQL _notification_route (Rule L: read from SQL migration, no second TS table)
  const p60Sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261216000017_p6_0_routing_templates_triggers_and_cron.sql'),
    'utf8',
  );
  const channelMatches = Array.from(p60Sql.matchAll(/'([A-Z_]+)',\s*'[A-Z]+',\s*'([a-z]+)',\s*'\/[^']*'/g));
  const validChannels = new Set(['orders', 'kitchen', 'payments', 'reservations', 'staff', 'promotions']);
  const badChannels = channelMatches.filter((m) => !validChannels.has(m[2]));
  assert(
    channelMatches.length >= 60 && badChannels.length === 0,
    `All ${channelMatches.length} SQL _notification_route channels map to the 6 Android channels`,
  );

  // 6. Behavioural sign-out test: cleanup resolves before authSignOut, and authSignOut still runs if cleanup rejects
  const order: string[] = [];
  let cleanupFinished = false;
  await performSignOut({
    clearSession: async () => { order.push('clearSession'); },
    cleanup: async () => {
      await new Promise((r) => setTimeout(r, 10));
      cleanupFinished = true;
      order.push('cleanup');
    },
    authSignOut: async () => {
      assert(cleanupFinished, 'cleanup resolved before authSignOut was called');
      order.push('authSignOut');
    },
    applyAuthState: async () => { order.push('applyAuthState'); },
  });
  assert(
    order.join(',') === 'clearSession,cleanup,authSignOut,applyAuthState',
    'performSignOut executes clearSession -> cleanup -> authSignOut -> applyAuthState',
  );

  let signedOutWhenOffline = false;
  await performSignOut({
    clearSession: async () => {},
    cleanup: async () => { throw new Error('network offline'); },
    authSignOut: async () => { signedOutWhenOffline = true; },
    applyAuthState: async () => {},
  });
  assert(signedOutWhenOffline, 'authSignOut still runs when cleanup rejects (offline)');

  // 7. i18n parity for P6-1 keys
  const p61Keys = [
    'notifications.prompt.shiftTitle',
    'notifications.prompt.shiftBody',
    'notifications.prompt.paymentTitle',
    'notifications.prompt.paymentBody',
    'notifications.prompt.notNow',
    'notifications.prompt.enable',
    'notifications.settings.permissionDeniedTitle',
    'notifications.settings.permissionDeniedBody',
    'notifications.settings.openSettings',
  ];
  assert(
    p61Keys.every((k) => Boolean(AREA_TRANSLATIONS_EN[k]) && Boolean(AREA_TRANSLATIONS_SW[k])),
    'All P6-1 i18n keys present in EN and SW',
  );

  console.log(`Prompt P6-1 Suite: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
