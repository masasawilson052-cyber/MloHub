import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildTrackingShareMessage,
  formatCountdownMinutes,
  formatDeliveredTiming,
  resolveTrackingState,
  sanitizeTrackingPayload,
} from '../components/tracking/trackingState';
import { TRACKING_EN } from '../i18n/tracking.en';
import { TRACKING_SW } from '../i18n/tracking.sw';
import type { Order } from '../types/domain';
import type { CustomerDeliveryInfo } from '../repositories/delivery.repository';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-ui12-1',
    orderNumber: 'MH-1042',
    customerId: 'cust-1',
    restaurantId: 'rest-1',
    restaurantName: 'Mama Amina Lishe',
    status: 'PREPARING',
    paymentStatus: 'SUCCESS',
    subtotalTzs: 19000,
    serviceFeeTzs: 500,
    deliveryFeeTzs: 1500,
    totalTzs: 21000,
    currency: 'TZS',
    fulfillmentType: 'Delivery',
    createdAt: '2026-12-22T09:52:00.000Z',
    updatedAt: '2026-12-22T10:00:00.000Z',
    etaWindowFrom: '2026-12-22T10:20:00.000Z',
    etaWindowTo: '2026-12-22T10:35:00.000Z',
    ...overrides,
  };
}

function makeDeliveryInfo(overrides: Partial<CustomerDeliveryInfo> = {}): CustomerDeliveryInfo {
  return {
    orderId: 'ord-ui12-1',
    orderNumber: 'MH-1042',
    status: 'OUT_FOR_DELIVERY',
    requiresHandoffCode: true,
    handoffCode: '4829',
    handoffVerified: false,
    driverFirstName: 'Juma',
    driverPhoneMasked: '+255754•••321',
    deliveryArrivedAt: null,
    amountToCollectTzs: 0,
    ...overrides,
  };
}

export async function runUi12OrderTrackingTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, fn: () => void) => {
    try {
      fn();
      console.log(`  [PASS] ${name}`);
      passed += 1;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  [FAIL] ${name}: ${msg}`);
      failed += 1;
    }
  };

  check('UI-12: trackingState maps delivery statuses & late signals', () => {
    const now = new Date('2026-12-22T10:10:00.000Z').getTime();
    assert.equal(resolveTrackingState(makeOrder({ status: 'PENDING' }), null, null, now).stageIndex, 0);
    assert.equal(resolveTrackingState(makeOrder({ status: 'ACCEPTED' }), null, null, now).stageIndex, 1);
    assert.equal(resolveTrackingState(makeOrder({ status: 'PREPARING' }), null, null, now).view, 'COOKING');
    assert.equal(resolveTrackingState(makeOrder({ status: 'READY' }), null, null, now).headlineKey, 'trackingHeadlinePacked');

    const lateKitchen = resolveTrackingState(
      makeOrder({ status: 'PREPARING', delayedAt: '2026-12-22T10:05:00.000Z', delayMinutes: 15 }),
      null,
      null,
      now
    );
    assert.equal(lateKitchen.late, true);
    assert.equal(lateKitchen.delayReason, 'KITCHEN');
    assert.equal(lateKitchen.delayMinutes, 15);

    const lateAuto = resolveTrackingState(
      makeOrder({ status: 'PREPARING', lateNotifiedCount: 1 }),
      null,
      null,
      now
    );
    assert.equal(lateAuto.late, true);
    assert.equal(lateAuto.delayReason, 'AUTO');
  });

  check('UI-12: trackingState maps pickup READY, ON_THE_WAY, handoff card guard & DETAILS >2h', () => {
    const now = new Date('2026-12-22T10:25:00.000Z').getTime();
    const pickupReady = resolveTrackingState(
      makeOrder({ status: 'READY', fulfillmentType: 'Takeaway' }),
      null,
      null,
      now
    );
    assert.equal(pickupReady.view, 'PICKUP_READY');
    assert.equal(pickupReady.totalStages, 4);

    const onWayNoCode = resolveTrackingState(
      makeOrder({ status: 'OUT_FOR_DELIVERY' }),
      makeDeliveryInfo({ requiresHandoffCode: false, handoffCode: null }),
      null,
      now
    );
    assert.equal(onWayNoCode.view, 'ON_THE_WAY');
    assert.equal(onWayNoCode.requiresHandoffCode, false);
    assert.equal(onWayNoCode.handoffCode, null);

    const finishedRecent = resolveTrackingState(
      makeOrder({ status: 'COMPLETED', completedAt: '2026-12-22T09:30:00.000Z' }),
      null,
      null,
      now
    );
    assert.equal(finishedRecent.view, 'DELIVERED');

    const finishedOld = resolveTrackingState(
      makeOrder({ status: 'COMPLETED', completedAt: '2026-12-22T07:00:00.000Z' }),
      null,
      null,
      now
    );
    assert.equal(finishedOld.view, 'DETAILS');
  });

  check('UI-12: formatCountdownMinutes never goes negative and switches to any minute now at 0', () => {
    const target = '2026-12-22T10:35:00.000Z';
    const before = formatCountdownMinutes(target, new Date('2026-12-22T10:26:00.000Z').getTime());
    assert.equal(before.minutesLeft, 9);
    assert.equal(before.isAnyMinuteNow, false);

    const past = formatCountdownMinutes(target, new Date('2026-12-22T10:40:00.000Z').getTime());
    assert.equal(past.minutesLeft, 0);
    assert.equal(past.isAnyMinuteNow, true);
  });

  check('UI-12: formatDeliveredTiming enforces +-2 minute on-time rule', () => {
    const target = '2026-12-22T10:30:00.000Z';
    assert.equal(formatDeliveredTiming('2026-12-22T10:28:00.000Z', target).status, 'ON_TIME');
    assert.equal(formatDeliveredTiming('2026-12-22T10:32:00.000Z', target).status, 'ON_TIME');

    const early = formatDeliveredTiming('2026-12-22T10:25:00.000Z', target);
    assert.equal(early.status, 'EARLY');
    assert.equal(early.minutes, 5);

    const late = formatDeliveredTiming('2026-12-22T10:37:00.000Z', target);
    assert.equal(late.status, 'LATE');
    assert.equal(late.minutes, 7);
  });

  check('UI-12: handover code never leaks into share message or analytics payloads', () => {
    const payload = sanitizeTrackingPayload({
      orderNumber: 'MH-1042',
      handoffCode: '4829',
      handoff_code: '4829',
      status: 'OUT_FOR_DELIVERY',
    });
    assert.equal('handoffCode' in payload, false);
    assert.equal('handoff_code' in payload, false);
    const shareMsg = buildTrackingShareMessage(makeOrder());
    assert.equal(shareMsg.includes('4829'), false);
  });

  check('UI-12: routes wired to /o/[number], OrderDetailSheet deleted, and EN/SW keys populated', () => {
    const root = process.cwd();
    assert.equal(fs.existsSync(path.join(root, 'components/orders/OrderDetailSheet.tsx')), false);
    const oRoute = fs.readFileSync(path.join(root, 'app/o/[number].tsx'), 'utf8');
    assert.equal(oRoute.includes('PENDING_ORDER_TRACKING'), true);
    assert.equal(oRoute.includes('/auth/phone'), true);

    const ordersTab = fs.readFileSync(path.join(root, 'app/(tabs)/orders.tsx'), 'utf8');
    const ordersListHook = fs.readFileSync(path.join(root, 'components/orders/list/useOrdersList.ts'), 'utf8');
    assert.equal(ordersTab.includes('/o/') || ordersListHook.includes('/o/'), true);
    assert.equal(ordersTab.includes('OrderDetailSheet'), false);

    const banner = fs.readFileSync(path.join(root, 'components/orders/ActiveOrderBanner.tsx'), 'utf8');
    assert.equal(banner.includes('/o/'), true);

    for (const key of Object.keys(TRACKING_EN)) {
      assert.ok(TRACKING_SW[key], `Missing SW translation for ${key}`);
    }
  });

  return { passed, failed };
}
