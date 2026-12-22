import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { groupNotificationsByOrder } from '../components/notifications/groupNotificationsByOrder';
import {
  dismissInAppBanner,
  emitInAppBanner,
  shouldEmitInAppBanner,
  subscribeInAppBanner,
} from '../components/notifications/inAppBannerStore';
import { sanitizeNotificationUrl } from '../utils/notificationRouting';
import { NOTIFICATIONS_UI14_EN } from '../i18n/notificationsUi14.en';
import { NOTIFICATIONS_UI14_SW } from '../i18n/notificationsUi14.sw';
import type { Notification } from '../context/NotificationContext';

function makeNotif(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n-1',
    userId: 'u-1',
    type: 'custom_meal_preparing',
    category: 'order',
    titleEn: 'Cooking now',
    titleSw: 'Inapikwa sasa',
    messageEn: 'Mama Amina is cooking your food',
    messageSw: 'Mama Amina anapika chakula chako',
    isRead: false,
    createdAt: '2026-12-22T10:00:00.000Z',
    timeAgoEn: 'Just now',
    timeAgoSw: 'Sasa hivi',
    restaurantName: 'Mama Amina',
    data: { orderNumber: 'MH-1042' },
    ...overrides,
  };
}

export async function runUi14NotificationsTests(): Promise<{ passed: number; failed: number }> {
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

  check('UI-14: groupNotificationsByOrder groups by order, sorts latest first, handles day sections & unread state', () => {
    const nowMs = new Date('2026-12-22T12:00:00.000Z').getTime();
    const list: Notification[] = [
      makeNotif({ id: 'n1', createdAt: '2026-12-22T11:55:00.000Z', isRead: true }),
      makeNotif({ id: 'n2', createdAt: '2026-12-22T11:40:00.000Z', isRead: false }),
      makeNotif({
        id: 'n3',
        category: 'reservation',
        createdAt: '2026-12-21T15:00:00.000Z',
        data: {},
        isRead: true,
      }),
    ];
    const sections = groupNotificationsByOrder(list, {
      nowMs,
      t: (k) => NOTIFICATIONS_UI14_EN[k] || k,
    });
    assert.equal(sections.length, 2);
    assert.equal(sections[0].title, 'Now');
    assert.equal(sections[0].entries[0].kind, 'ORDER_GROUP');
    if (sections[0].entries[0].kind === 'ORDER_GROUP') {
      assert.equal(sections[0].entries[0].latest.id, 'n1');
      assert.equal(sections[0].entries[0].older.length, 1);
      assert.equal(sections[0].entries[0].hasUnread, true);
    }
    assert.equal(sections[1].title, 'Yesterday');
    assert.equal(sections[1].entries[0].kind, 'SINGLE');
  });

  check('UI-14: inAppBannerStore blocks offers & active-order alerts, emits & replaces order banners', () => {
    assert.equal(
      shouldEmitInAppBanner({ category: 'offer', orderNumber: 'MH-1042', activeOrderNumber: null }),
      false
    );
    assert.equal(
      shouldEmitInAppBanner({ category: 'order', orderNumber: 'MH-1042', activeOrderNumber: 'MH-1042' }),
      false
    );
    assert.equal(
      shouldEmitInAppBanner({ category: 'order', orderNumber: 'MH-1042', activeOrderNumber: 'MH-9999' }),
      true
    );

    let latestTitle = '';
    const unsub = subscribeInAppBanner((ev) => {
      latestTitle = ev?.title || '';
    });
    const emitted = emitInAppBanner({
      id: 'b1',
      category: 'order',
      orderNumber: 'MH-1042',
      title: 'On the way · arrives 13:24',
      restaurantName: 'Mama Amina',
      activeOrderNumber: null,
    });
    assert.equal(emitted, true);
    assert.equal(latestTitle, 'On the way · arrives 13:24');
    dismissInAppBanner();
    unsub();
  });

  check('UI-14: sanitizeNotificationUrl blocks arbitrary external URLs', () => {
    assert.equal(sanitizeNotificationUrl('/o/MH-1042'), '/o/MH-1042');
    assert.equal(sanitizeNotificationUrl('https://evil.example.com/phish'), '/notifications');
    assert.equal(sanitizeNotificationUrl('//evil.example.com'), '/notifications');
  });

  check('UI-14: push service splits channels by variant, registers categories, and uses SoftAsk without Alert for customer', () => {
    const root = process.cwd();
    const pushSrc = fs.readFileSync(path.join(root, 'services/pushNotifications.service.ts'), 'utf8');
    assert.equal(pushSrc.includes('getCustomerChannelConfigs'), true);
    assert.equal(pushSrc.includes("deleteNotificationChannelAsync?.('kitchen')"), true);
    assert.equal(pushSrc.includes("deleteNotificationChannelAsync?.('staff')"), true);
    assert.equal(pushSrc.includes("setNotificationCategoryAsync('order_on_the_way'"), true);
    assert.equal(pushSrc.includes('?call=rider'), true);
    assert.equal(pushSrc.includes('openSoftAskSheet'), true);
  });

  check('UI-14: NotificationContext moves INITIAL_NOTIFICATIONS to demo/ and Settings uses UI-15 channels without Email', () => {
    const root = process.cwd();
    const ctxSrc = fs.readFileSync(path.join(root, 'context/NotificationContext.tsx'), 'utf8');
    assert.equal(ctxSrc.includes('IS_DEMO_BUILD'), true);
    assert.equal(ctxSrc.includes("require('../demo/sampleNotifications')"), true);
    assert.equal(fs.existsSync(path.join(root, 'demo/sampleNotifications.ts')), true);

    const settingsSrc = fs.readFileSync(path.join(root, 'app/notifications/settings.tsx'), 'utf8');
    assert.equal(settingsSrc.includes('order_updates_channel'), true);
    assert.equal(settingsSrc.includes('booking_updates_channel'), true);
    assert.equal(settingsSrc.includes('notifSettingsAlwaysOn'), true);
    assert.equal(settingsSrc.includes('emailEnabled'), false);

    for (const key of Object.keys(NOTIFICATIONS_UI14_EN)) {
      assert.ok(NOTIFICATIONS_UI14_SW[key], `Missing SW translation for ${key}`);
    }
  });

  return { passed, failed };
}
