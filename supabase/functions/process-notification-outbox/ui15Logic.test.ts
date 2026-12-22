import { assert, assertEquals } from 'jsr:@std/assert';
import {
  buildOrderNotificationMetadata,
  hasHandoffCodeLeak,
  resolveRestaurantShortName,
  shouldSendCustomerPush,
  shouldSendOrderSms,
} from './ui15Logic.ts';
import { formatEATTime, renderTemplate } from './render.ts';

Deno.test('order tag/collapseId/threadId equal across stages of one order and distinct across orders', () => {
  const a1 = buildOrderNotificationMetadata('ORDER_ACCEPTED', 'ord_1', 'ORDER');
  const a2 = buildOrderNotificationMetadata('ORDER_OUT_FOR_DELIVERY', 'ord_1', 'ORDER');
  const b1 = buildOrderNotificationMetadata('ORDER_ACCEPTED', 'ord_2', 'ORDER');

  assertEquals(a1.tag, 'order-ord_1');
  assertEquals(a1.collapseId, 'order-ord_1');
  assertEquals(a1.threadId, 'order-ord_1');
  assertEquals(a2.tag, a1.tag);
  assertEquals(a1.categoryId, 'order_update');
  assertEquals(a2.categoryId, 'order_on_the_way');
  assert(b1.tag !== a1.tag);
});

Deno.test('offers have no order tag and use promotions channel with default priority', () => {
  const promo = buildOrderNotificationMetadata('PROMOTIONAL_CAMPAIGN', 'camp_1', 'PROMOTION');
  assertEquals(promo.tag, undefined);
  assertEquals(promo.channelIdOverride, 'promotions');
  assertEquals(promo.priorityOverride, 'default');
});

Deno.test('ORDER_CREATED makes no customer push and ORDER_READY only for pickup', () => {
  assertEquals(shouldSendCustomerPush('ORDER_CREATED', 'Delivery'), false);
  assertEquals(shouldSendCustomerPush('ORDER_READY', 'Delivery'), false);
  assertEquals(shouldSendCustomerPush('ORDER_READY', 'Takeaway'), true);
});

Deno.test('SMS skipped when active push token exists and APP channel, sent when missing or failed, never PREPARING/COMPLETED', () => {
  assertEquals(
    shouldSendOrderSms({
      eventType: 'ORDER_ACCEPTED',
      smsUpdatesEnabled: true,
      hasActiveCustomerPushToken: true,
      pushEnabled: true,
      orderUpdatesChannel: 'APP',
      recentPushFailed: false,
    }),
    false
  );
  assertEquals(
    shouldSendOrderSms({
      eventType: 'ORDER_ACCEPTED',
      smsUpdatesEnabled: true,
      hasActiveCustomerPushToken: false,
      pushEnabled: true,
      orderUpdatesChannel: 'APP',
      recentPushFailed: false,
    }),
    true
  );
  assertEquals(
    shouldSendOrderSms({
      eventType: 'ORDER_ACCEPTED',
      smsUpdatesEnabled: true,
      hasActiveCustomerPushToken: true,
      pushEnabled: true,
      orderUpdatesChannel: 'APP',
      recentPushFailed: true,
    }),
    true
  );
  assertEquals(
    shouldSendOrderSms({
      eventType: 'ORDER_PREPARING',
      smsUpdatesEnabled: true,
      hasActiveCustomerPushToken: false,
      pushEnabled: false,
      orderUpdatesChannel: 'SMS',
      recentPushFailed: true,
    }),
    false
  );
  assertEquals(
    shouldSendOrderSms({
      eventType: 'ORDER_COMPLETED',
      smsUpdatesEnabled: true,
      hasActiveCustomerPushToken: false,
      pushEnabled: false,
      orderUpdatesChannel: 'SMS',
      recentPushFailed: true,
    }),
    false
  );
});

Deno.test('handoff code never leaks into rendered push title, body, or data', () => {
  const title = renderTemplate('{{rider_name}} is outside', { rider_name: 'Juma' });
  const body = renderTemplate('Meet them at the gate with your 4-digit code.', {});
  assertEquals(
    hasHandoffCodeLeak('4912', { title, body, data: { orderId: 'ord_1', stage: 'OUT_FOR_DELIVERY' } }),
    false
  );
});

Deno.test('long restaurant name uses short_name fallback <= 18 chars and titles <= 40 chars; 24h EAT time', () => {
  const short = resolveRestaurantShortName(null, 'Mama Amina Lishe Bora Dar es Salaam');
  assert(short.length <= 18);
  const title = `${short} accepted your order`;
  assert(title.length <= 40, `Title too long: ${title.length}`);
  const eat = formatEATTime('2026-12-22T10:24:00Z');
  assertEquals(eat, '13:24');
});
