import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { groupOrdersByMonth } from '../components/orders/list/groupOrdersByMonth';
import { findUsualOrders } from '../components/orders/list/findUsualOrders';
import { resolveHistoryActions } from '../components/orders/list/historyActions';
import { buildCancelBookingCopy } from '../components/orders/bookings/bookingCopy';
import {
  computeReorderPreviewTotal,
  executeOrderAgain,
  ReorderServerPreview,
} from '../services/cart/reorderOrder';
import { ORDERS_UI13_EN } from '../i18n/ordersUi13.en';
import { ORDERS_UI13_SW } from '../i18n/ordersUi13.sw';
import type { Order } from '../types/domain';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    orderNumber: 'MH-1001',
    customerId: 'cust-1',
    restaurantId: 'rest-1',
    restaurantName: 'Mama Amina Lishe',
    status: 'COMPLETED',
    paymentStatus: 'SUCCESS',
    subtotalTzs: 12000,
    serviceFeeTzs: 500,
    deliveryFeeTzs: 2000,
    totalTzs: 14500,
    currency: 'TZS',
    fulfillmentType: 'Delivery',
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:30:00.000Z',
    completedAt: '2026-12-18T10:30:00.000Z',
    items: [
      {
        id: 'oi-1',
        orderId: 'ord-1',
        menuItemId: 'dish-pilau',
        itemNameSnapshot: 'Pilau ya kuku',
        priceSnapshot: 12000,
        quantity: 1,
        subtotal: 12000,
      },
    ],
    ...overrides,
  };
}

export async function runUi13OrdersTabTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, fn: () => void | Promise<void>) => {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        console.log(`  [PASS] ${name}`);
        passed += 1;
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`  [FAIL] ${name}: ${msg}`);
        failed += 1;
      });
  };

  await check('UI-13: groupOrdersByMonth groups across year boundary in EN and SW', () => {
    const orders = [
      makeOrder({ id: 'o1', completedAt: '2027-01-05T10:00:00.000Z' }),
      makeOrder({ id: 'o2', completedAt: '2026-12-20T10:00:00.000Z' }),
      makeOrder({ id: 'o3', completedAt: '2026-12-01T10:00:00.000Z' }),
    ];
    const enBuckets = groupOrdersByMonth(orders, (o) => o.completedAt, (k) => ORDERS_UI13_EN[k] || k);
    assert.equal(enBuckets.length, 2);
    assert.equal(enBuckets[0].title, 'January');
    assert.equal(enBuckets[0].items.length, 1);
    assert.equal(enBuckets[1].title, 'December');
    assert.equal(enBuckets[1].items.length, 2);

    const swBuckets = groupOrdersByMonth(orders, (o) => o.completedAt, (k) => ORDERS_UI13_SW[k] || k);
    assert.equal(swBuckets[0].title, 'Januari');
    assert.equal(swBuckets[1].title, 'Desemba');
  });

  await check('UI-13: findUsualOrders requires >=3 completed orders and flags closed restaurant', () => {
    const nowMs = new Date('2026-12-22T12:00:00.000Z').getTime();
    assert.equal(findUsualOrders([makeOrder({ id: '1' }), makeOrder({ id: '2' })], { nowMs }).length, 0);

    const orders = [
      makeOrder({ id: '1', restaurantId: 'r1', completedAt: '2026-12-20T10:00:00.000Z' }),
      makeOrder({ id: '2', restaurantId: 'r1', completedAt: '2026-12-18T10:00:00.000Z' }),
      makeOrder({ id: '3', restaurantId: 'r2', completedAt: '2026-12-15T10:00:00.000Z' }),
    ];
    const usual = findUsualOrders(orders, {
      nowMs,
      closedRestaurants: { r1: { isClosed: true, opensAt: '17:00' } },
    });
    assert.equal(usual.length, 1);
    assert.equal(usual[0].restaurantId, 'r1');
    assert.equal(usual[0].isClosed, true);
    assert.equal(usual[0].opensAt, '17:00');
  });

  await check('UI-13: resolveHistoryActions handles rated, unrated <=7d, >7d, and cancelled refunds', () => {
    const nowMs = new Date('2026-12-22T12:00:00.000Z').getTime();
    assert.deepEqual(
      resolveHistoryActions(makeOrder({ completedAt: '2026-12-20T10:00:00.000Z' }), { nowMs, isRated: true }),
      ['REORDER', 'RECEIPT']
    );
    assert.deepEqual(
      resolveHistoryActions(makeOrder({ completedAt: '2026-12-20T10:00:00.000Z' }), { nowMs, isRated: false }),
      ['REORDER', 'RATE_IT']
    );
    assert.deepEqual(
      resolveHistoryActions(makeOrder({ completedAt: '2026-12-10T10:00:00.000Z' }), { nowMs, isRated: false }),
      ['REORDER', 'RECEIPT']
    );
    assert.deepEqual(
      resolveHistoryActions(makeOrder({ status: 'CANCELLED', paymentStatus: 'REFUNDED' }), { nowMs }),
      ['ORDER_AGAIN', 'SEE_REFUND']
    );
    assert.deepEqual(
      resolveHistoryActions(makeOrder({ status: 'CANCELLED', paymentStatus: 'PENDING_CASH' }), { nowMs }),
      ['ORDER_AGAIN']
    );
  });

  await check('UI-13: Reorder preview excludes sold-out, uses current_price_tzs, blocks closed, and never adds on lookup fail', async () => {
    const preview: ReorderServerPreview = {
      restaurant_available: true,
      restaurant_id: 'rest-1',
      available_items: [{ menu_item_id: 'd1', name: 'Chipsi', price_tzs: 4000, quantity: 1 }],
      price_changed_items: [
        { menu_item_id: 'd2', name: 'Pilau', historical_price_tzs: 12000, current_price_tzs: 14000, quantity: 2 },
      ],
      unavailable_items: [{ menu_item_id: 'd3', name: 'Samosa' }],
    };
    const totals = computeReorderPreviewTotal(preview);
    assert.equal(totals.availableCount, 2);
    assert.equal(totals.totalCount, 3);
    assert.equal(totals.totalTzs, 4000 + 14000 * 2);

    const added: any[] = [];
    const res = await executeOrderAgain({
      order: makeOrder(),
      preview,
      addToCart: async (item) => added.push(item),
    });
    assert.equal(res.status, 'SUCCESS');
    assert.equal(added.length, 2);
    assert.equal(added[1].priceTzs, 14000);

    const closedAdded: any[] = [];
    const closedRes = await executeOrderAgain({
      order: makeOrder(),
      preview: { ...preview, restaurant_available: false },
      addToCart: async (item) => closedAdded.push(item),
    });
    assert.equal(closedRes.status, 'ALL_UNAVAILABLE');
    assert.equal(closedAdded.length, 0);

    const failedAdded: any[] = [];
    const failRes = await executeOrderAgain({
      order: makeOrder(),
      prepareItem: async () => ({ status: 'LOOKUP_FAILED', reason: 'Network down' }),
      addToCart: async (item) => failedAdded.push(item),
    });
    assert.equal(failRes.status, 'LOOKUP_FAILED');
    assert.equal(failedAdded.length, 0);
  });

  await check('UI-13: Booking cancel copy shows manual review for paid deposit without promising refund amount', () => {
    const copy = buildCancelBookingCopy(
      {
        id: 'bk-1',
        restaurantId: 'r1',
        reservationDate: '2026-12-27',
        reservationTime: '19:30',
        partySize: 4,
        status: 'confirmed',
        isDepositPaid: true,
        depositAmountTzs: 20000,
      },
      (k) => ORDERS_UI13_EN[k] || k
    );
    assert.equal(copy.includes('reviewed by our team'), true);
    assert.equal(copy.includes('24 hours'), true);
    assert.equal(copy.includes('refunded'), false);
  });

  await check('UI-13: Orders tab removes SegmentedControl, Bookings redirects, and EN/SW keys populated', () => {
    const root = process.cwd();
    const ordersSrc = fs.readFileSync(path.join(root, 'app/(tabs)/orders.tsx'), 'utf8');
    assert.equal(ordersSrc.includes('SegmentedControl'), false);
    assert.equal(ordersSrc.includes('InProgressCard'), true);
    assert.equal(ordersSrc.includes('HistorySection'), true);

    const bookingsSrc = fs.readFileSync(path.join(root, 'app/(tabs)/bookings.tsx'), 'utf8');
    assert.equal(bookingsSrc.includes('/(tabs)/orders'), true);

    for (const key of Object.keys(ORDERS_UI13_EN)) {
      assert.ok(ORDERS_UI13_SW[key], `Missing SW translation for ${key}`);
    }
  });

  return { passed, failed };
}
