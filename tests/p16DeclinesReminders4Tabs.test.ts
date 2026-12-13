import fs from 'node:fs';
import path from 'node:path';
import { ORDERS_P16_EN } from '../i18n/ordersP16.en';
import { ORDERS_P16_SW } from '../i18n/ordersP16.sw';
import {
  CANCELLATION_REASON_CODES,
  STAFF_DECLINE_REASON_CODES,
  formatHonestTimeWindow,
  getReminderEligibility,
  canCallRestaurantForOrder,
  inferDeclineReasonCode,
} from '../utils/orderDeclineReasons';
import { Order } from '../types/domain';

export function runP16DeclinesReminders4TabsSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ ${label}`);
    }
  };

  console.log('\n=== Prompt P1-6: Declines, Reminders, Call & 4-Tab Nav Suite ===');

  // 1. i18n parity
  const enKeys = Object.keys(ORDERS_P16_EN).sort();
  const swKeys = Object.keys(ORDERS_P16_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `ORDERS_P16_EN and ORDERS_P16_SW have exact key parity (${enKeys.length} keys)`
  );
  assert(
    ORDERS_P16_EN.declineReasonITEM_SOLD_OUT === 'a dish is sold out' &&
      ORDERS_P16_SW.declineReasonITEM_SOLD_OUT === 'chakula kimeisha',
    'ITEM_SOLD_OUT coded decline labels present in EN & SW'
  );

  // 2. Reason codes & inference
  assert(CANCELLATION_REASON_CODES.length === 10, 'All 10 cancellation_reason_code values defined');
  assert(STAFF_DECLINE_REASON_CODES.includes('ITEM_SOLD_OUT') && STAFF_DECLINE_REASON_CODES.includes('OTHER'), 'Staff decline list includes ITEM_SOLD_OUT and OTHER');
  assert(inferDeclineReasonCode('ITEM_SOLD_OUT', '') === 'ITEM_SOLD_OUT', 'Explicit code preserved');
  assert(inferDeclineReasonCode(null, 'Chakula kimeisha') === 'ITEM_SOLD_OUT', 'Legacy Swahili text inferred as ITEM_SOLD_OUT');

  // 3. Honest 10-minute time window
  const win = formatHonestTimeWindow('2026-12-13T09:40:00Z'); // 12:40 EAT -> 12:40–12:50
  assert(win !== null && win.start === '12:40' && win.end === '12:50', `Honest time window formats as 12:40–12:50 (got ${win?.start}–${win?.end})`);

  // 4. Reminder eligibility & Call button gating
  const nowMs = Date.parse('2026-12-13T10:00:00Z');
  const pendingFresh = {
    id: 'o1',
    status: 'PENDING',
    createdAt: '2026-12-13T09:58:00Z',
    restaurantContactPhone: '+255754000101',
    reminderCount: 0,
  } as unknown as Order;
  assert(!getReminderEligibility(pendingFresh, nowMs).visible, 'Remind hidden when PENDING < 5 min');
  assert(!canCallRestaurantForOrder(pendingFresh), 'Call button hidden while PENDING');

  const pendingWaiting6m = { ...pendingFresh, createdAt: '2026-12-13T09:54:00Z' } as Order;
  assert(getReminderEligibility(pendingWaiting6m, nowMs).canSend, 'Remind enabled when PENDING >= 5 min');

  const pendingCooldown = {
    ...pendingWaiting6m,
    reminderCount: 1,
    lastRemindedAt: '2026-12-13T09:58:00Z',
  } as Order;
  const cd = getReminderEligibility(pendingCooldown, nowMs);
  assert(cd.visible && !cd.canSend && cd.reason === 'COOLDOWN', 'Remind blocked within 5-minute cooldown');

  const pendingMaxed = {
    ...pendingWaiting6m,
    reminderCount: 3,
    lastRemindedAt: '2026-12-13T09:40:00Z',
  } as Order;
  const maxed = getReminderEligibility(pendingMaxed, nowMs);
  assert(maxed.visible && !maxed.canSend && maxed.reason === 'LIMIT_REACHED', '4th reminder blocked (max 3)');

  const acceptedOrder = {
    ...pendingFresh,
    status: 'ACCEPTED',
    estimatedReadyAt: '2026-12-13T09:55:00Z',
  } as Order;
  assert(canCallRestaurantForOrder(acceptedOrder), 'Call button visible after ACCEPTED when branch phone exists');
  assert(getReminderEligibility(acceptedOrder, nowMs).canSend, 'Remind enabled when cooking past honest ready time');

  // 5. File size (< 400 lines) & 4-tab layout
  const newFiles = [
    'utils/orderDeclineReasons.ts',
    'components/orders/OrderDeclinedCard.tsx',
    'components/orders/OrderRemindAndCallBar.tsx',
    'components/orders/OrdersHubHeader.tsx',
    'components/restaurant/kitchen/KitchenRejectReasonModal.tsx',
    'app/(tabs)/_layout.tsx',
  ];
  for (const rel of newFiles) {
    const abs = path.join(process.cwd(), rel);
    const exists = fs.existsSync(abs);
    assert(exists, `${rel} exists`);
    if (exists) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines <= 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  const tabsLayoutSrc = fs.readFileSync(path.join(process.cwd(), 'app/(tabs)/_layout.tsx'), 'utf8');
  assert(
    tabsLayoutSrc.includes("t('tabHomeLabel')") &&
      tabsLayoutSrc.includes("t('tabSearchLabel')") &&
      tabsLayoutSrc.includes("t('tabOrders')") &&
      tabsLayoutSrc.includes("t('tabProfile')") &&
      tabsLayoutSrc.includes('name="custom"') &&
      tabsLayoutSrc.includes('name="bookings"'),
    '4-tab layout configured (Home, Search, Orders, Profile) with /custom and /bookings preserved via href: null'
  );

  return { passed, failed };
}
