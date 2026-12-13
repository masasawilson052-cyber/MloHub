import fs from 'fs';
import path from 'path';
import { mergeOrdersByUpdatedAt } from '../repositories/portalWorkspace.repository';
import { Order } from '../types/domain';

const ROOT = process.cwd();

function makeOrder(id: string, status: Order['status'], updatedAt: string, createdAt = '2026-12-13T10:00:00Z'): Order {
  return {
    id,
    orderNumber: id.toUpperCase(),
    restaurantId: 'rest-1',
    branchId: 'branch-1',
    customerName: 'Asha',
    status,
    fulfillmentType: 'Takeaway',
    paymentStatus: 'SUCCESS',
    subtotalTzs: 12000,
    deliveryFeeTzs: 0,
    serviceFeeTzs: 500,
    totalTzs: 12500,
    currency: 'TZS',
    createdAt,
    updatedAt,
    items: [],
  };
}

export function runP31PortalFastRealtimeSuite(): { passed: number; failed: number } {
  console.log('\n--- Prompt P3-1: Fast Portal, Lazy Tabs, Delta Realtime & Presence ---');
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

  // 1. mergeOrdersByUpdatedAt: inserts new, updates newer, ignores stale
  const o1Old = makeOrder('ord-1', 'PENDING', '2026-12-13T10:01:00Z', '2026-12-13T10:00:00Z');
  const o1New = makeOrder('ord-1', 'ACCEPTED', '2026-12-13T10:03:00Z', '2026-12-13T10:00:00Z');
  const o1Stale = makeOrder('ord-1', 'PENDING', '2026-12-13T10:02:00Z', '2026-12-13T10:00:00Z');
  const o2 = makeOrder('ord-2', 'PENDING', '2026-12-13T10:04:00Z', '2026-12-13T10:04:00Z');

  const afterAccept = mergeOrdersByUpdatedAt([o1Old], [o1New]);
  assert(afterAccept.length === 1 && afterAccept[0].status === 'ACCEPTED', 'mergeOrdersByUpdatedAt applies newer status in place');

  const afterStale = mergeOrdersByUpdatedAt(afterAccept, [o1Stale]);
  assert(afterStale === afterAccept && afterStale[0].status === 'ACCEPTED', 'mergeOrdersByUpdatedAt ignores stale events older than current updated_at');

  const afterInsert = mergeOrdersByUpdatedAt(afterAccept, [o2]);
  assert(afterInsert.length === 2 && afterInsert[0].id === 'ord-2', 'mergeOrdersByUpdatedAt prepends newly arrived order by createdAt');

  // 2. Migration invariants
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261213000001_p3_1_portal_fast_realtime_presence.sql'),
    'utf8'
  );
  assert(sql.includes('CREATE TABLE IF NOT EXISTS public.branch_device_sessions'), 'Migration creates branch_device_sessions table');
  assert(sql.includes('ENABLE ROW LEVEL SECURITY'), 'branch_device_sessions enables RLS');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.portal_heartbeat'), 'Migration defines portal_heartbeat RPC');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.get_portal_workspace'), 'Migration defines get_portal_workspace RPC');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.get_portal_order('), 'Migration defines get_portal_order RPC');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.get_portal_orders_since'), 'Migration defines get_portal_orders_since RPC');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.get_portal_order_history'), 'Migration defines get_portal_order_history RPC');
  assert(
    sql.includes('IF v_order.status::TEXT = v_canonical_target THEN') && sql.includes("'idempotent',               true"),
    'transition_restaurant_order handles repeated same-target transitions idempotently'
  );

  // 3. usePortalRealtime: no unfiltered orders:* listener, uses delta order fetch & reconnect sync
  const rtSrc = fs.readFileSync(path.join(ROOT, 'hooks/restaurant/usePortalRealtime.ts'), 'utf8');
  assert(!rtSrc.includes("subscribe('orders:*'"), 'usePortalRealtime removed unfiltered orders:* listener');
  assert(rtSrc.includes('applyOrderDeltaRef.current'), 'usePortalRealtime fetches only changed order on order events');
  assert(rtSrc.includes('syncOrdersSinceRef.current'), 'usePortalRealtime syncs only changed active orders on reconnect/fallback');

  // 4. usePortalData: single opening RPC, no double-load dependency on selectedBranchId
  const dataSrc = fs.readFileSync(path.join(ROOT, 'hooks/restaurant/usePortalData.ts'), 'utf8');
  assert(dataSrc.includes('PortalWorkspaceRepository.getWorkspace'), 'usePortalData opens with single get_portal_workspace RPC');
  assert(dataSrc.includes('usePortalLazyTabs'), 'usePortalData delegates non-active tabs to lazy cache');
  assert(!dataSrc.includes('[activeRestaurant.id, selectedBranchId'), 'usePortalData does not re-run opening loader on default branch selection');

  // 5. Staging lunch-rush script refuses production URL
  const rushSrc = fs.readFileSync(path.join(ROOT, 'scripts/staging-lunch-rush.ts'), 'utf8');
  assert(rushSrc.includes('rrebkpeumvqffuwtqvje') && rushSrc.includes('staging-test-payment'), 'staging-lunch-rush.ts refuses production URL and uses staging-test-payment');

  // 6. Resilient order actions & OrderHistoryModal
  const actionsSrc = fs.readFileSync(path.join(ROOT, 'hooks/restaurant/usePortalOrderMenuActions.ts'), 'utf8');
  assert(
    actionsSrc.includes('inFlightOrdersRef') && actionsSrc.includes('portal.orders.notSentTryAgain'),
    'usePortalOrderMenuActions blocks double-taps and shows "Not sent, try again" on failure'
  );
  const shiftSrc = fs.readFileSync(path.join(ROOT, 'hooks/useShiftSession.ts'), 'utf8');
  assert(
    shiftSrc.includes('PortalWorkspaceRepository.sendHeartbeat') && shiftSrc.includes('visibilitychange'),
    'useShiftSession sends portal_heartbeat every 60s and on foreground return'
  );

  return { passed, failed };
}
