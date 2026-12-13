import fs from 'fs';
import path from 'path';
import { getNextActionForOrder } from '../utils/orderActionHelpers';
import { Order } from '../types/domain';

const ROOT = process.cwd();

function mkOrder(status: Order['status'], fulfillmentType: Order['fulfillmentType']): Order {
  return {
    id: 'ord-test',
    orderNumber: 'MLH-TEST',
    restaurantId: 'rest-1',
    status,
    fulfillmentType,
    paymentStatus: 'SUCCESS',
    subtotalTzs: 15000,
    deliveryFeeTzs: 2000,
    serviceFeeTzs: 500,
    totalTzs: 17500,
    currency: 'TZS',
    items: [],
    createdAt: '2026-12-13T10:00:00Z',
    updatedAt: '2026-12-13T10:00:00Z',
  };
}

export function runP32OneTapAutoAcceptSuite(): { passed: number; failed: number } {
  console.log('\n--- Prompt P3-2: One-Tap Accept, Fewer Steps, Safe Auto-Accept & Order Settings ---');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, name: string) => {
    if (cond) {
      console.log(`  ✓ ${name}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${name}`);
      failed++;
    }
  };

  // 1. OrderActionBar next-action progression by order type
  assert(
    getNextActionForOrder(mkOrder('ACCEPTED', 'Delivery'), 'en')?.nextStatus === 'PREPARING',
    'Legacy ACCEPTED order transitions to PREPARING'
  );
  assert(
    getNextActionForOrder(mkOrder('PREPARING', 'Delivery'), 'en')?.nextStatus === 'READY',
    'PREPARING order transitions to READY'
  );
  assert(
    getNextActionForOrder(mkOrder('READY', 'Delivery'), 'en')?.nextStatus === 'OUT_FOR_DELIVERY',
    'READY Delivery order transitions to OUT_FOR_DELIVERY'
  );
  assert(
    getNextActionForOrder(mkOrder('OUT_FOR_DELIVERY', 'Delivery'), 'en')?.nextStatus === 'COMPLETED',
    'OUT_FOR_DELIVERY Delivery order transitions to COMPLETED (Delivered)'
  );
  assert(
    getNextActionForOrder(mkOrder('READY', 'Takeaway'), 'en')?.nextStatus === 'COMPLETED' &&
      getNextActionForOrder(mkOrder('READY', 'Takeaway'), 'en')?.label === 'Picked up',
    'READY Takeaway order transitions to COMPLETED with "Picked up" label'
  );
  assert(
    getNextActionForOrder(mkOrder('READY', 'Dine-In'), 'en')?.nextStatus === 'COMPLETED' &&
      getNextActionForOrder(mkOrder('READY', 'Dine-In'), 'en')?.label === 'Served',
    'READY Dine-In order transitions to COMPLETED with "Served" label'
  );

  // 2. Migration invariants
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261213000005_p3_2_one_tap_auto_accept.sql'),
    'utf8'
  );
  assert(sql.includes('usual_prep_minutes INTEGER NOT NULL DEFAULT 20'), 'Branch adds usual_prep_minutes (default 20)');
  assert(sql.includes('auto_accept_enabled BOOLEAN NOT NULL DEFAULT FALSE'), 'Branch adds auto_accept_enabled (default FALSE)');
  assert(sql.includes('auto_accept_max_tzs INTEGER NOT NULL DEFAULT 150000'), 'Branch adds auto_accept_max_tzs (default 150,000)');
  assert(sql.includes('auto_accept_max_items INTEGER NOT NULL DEFAULT 15'), 'Branch adds auto_accept_max_items (default 15)');
  assert(sql.includes('kitchen_staff_can_accept BOOLEAN NOT NULL DEFAULT TRUE'), 'Branch adds kitchen_staff_can_accept (default TRUE)');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.maybe_auto_accept_order'), 'Defines maybe_auto_accept_order RPC');
  assert(sql.includes("INTERVAL '2 minutes'"), 'Auto-accept requires device heartbeat within last 2 minutes');
  assert(sql.includes("'SYSTEM_AUTO_ACCEPT'"), 'Auto-accept logs actor SYSTEM_AUTO_ACCEPT');
  assert(sql.includes('public.maybe_auto_accept_order(v_payment.order_id)'), 'confirm_payment_webhook_rpc calls maybe_auto_accept_order in same transaction');
  assert(
    sql.includes("v_order.status = 'PENDING' AND p_next_status IN ('ACCEPTED', 'PREPARING')") &&
      sql.includes('v_chef_can_accept'),
    'transition_restaurant_order allows PENDING -> PREPARING and gates CHEF accept by kitchen_staff_can_accept'
  );
  assert(sql.includes('p_minutes NOT IN (5, 10, 15, 30)'), 'delay_restaurant_order_secure allows +5, +10, +15, +30 minutes');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.update_branch_order_settings_secure'), 'Defines update_branch_order_settings_secure RPC');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.create_branch_test_order_secure'), 'Defines create_branch_test_order_secure RPC');

  // 3. UI unification: both Orders & Kitchen use OrderActionBar; no second accept dialog in KitchenBoard
  const incomingSrc = fs.readFileSync(path.join(ROOT, 'components/restaurant/orders/IncomingOrderCard.tsx'), 'utf8');
  const kitchenCardSrc = fs.readFileSync(path.join(ROOT, 'components/restaurant/kitchen/KitchenOrderCard.tsx'), 'utf8');
  const kitchenBoardSrc = fs.readFileSync(path.join(ROOT, 'components/restaurant/KitchenBoard.tsx'), 'utf8');
  assert(incomingSrc.includes('<OrderActionBar'), 'IncomingOrderCard renders unified OrderActionBar');
  assert(kitchenCardSrc.includes('<OrderActionBar'), 'KitchenOrderCard renders unified OrderActionBar');
  assert(!kitchenBoardSrc.includes('KitchenPrepAcceptSheet'), 'KitchenBoard removed duplicate KitchenPrepAcceptSheet dialog');

  // 4. Order Settings & auto-accept chime
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'components/restaurant/RestaurantSettings.tsx'), 'utf8');
  const audioSrc = fs.readFileSync(path.join(ROOT, 'services/orderAlertAudio.ts'), 'utf8');
  assert(settingsSrc.includes('<SettingsOrderSection'), 'RestaurantSettings mounts SettingsOrderSection');
  assert(audioSrc.includes("'auto-accept'") && audioSrc.includes('setAlertVolume'), 'orderAlertAudio supports distinct auto-accept chime and volume control');

  return { passed, failed };
}
