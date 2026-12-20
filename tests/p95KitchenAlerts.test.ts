import assert from 'node:assert/strict';
import { buildSpokenNewOrderAnnouncement, spokenTzs } from '../utils/spokenTzs';
import {
  ALERT_TEST_STALE_MS,
  detectDeviceMaker,
  getDeviceMakerSteps,
  isAlertTestStale,
} from '../lib/batteryGuideLogic';
import { buildKitchenTicketHtml } from '../utils/kitchenTicketHtml';
import { COMMON_EN } from '../i18n/areas/common.en';
import { COMMON_SW } from '../i18n/areas/common.sw';

export async function runP95KitchenAlertsTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P9-5: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P9-5: ${name}:`, err);
      failed++;
    }
  };

  await check('spokenTzs converts TZS amounts to Swahili and English words', () => {
    assert.equal(spokenTzs(12000, 'sw'), 'elfu kumi na mbili');
    assert.equal(spokenTzs(7500, 'sw'), 'elfu saba na mia tano');
    assert.equal(spokenTzs(12000, 'en'), 'twelve thousand');
    assert.equal(spokenTzs(7500, 'en'), 'seven thousand five hundred');

    assert.equal(
      buildSpokenNewOrderAnnouncement({
        amountTzs: 12000,
        fulfillmentType: 'Takeaway',
        language: 'sw',
      }),
      'Oda mpya. Elfu kumi na mbili. Kuchukua.'
    );
    assert.equal(
      buildSpokenNewOrderAnnouncement({
        amountTzs: 12000,
        fulfillmentType: 'Takeaway',
        language: 'en',
      }),
      'New order. Twelve thousand. Takeaway.'
    );
  });

  await check('battery guide detects Tecno, Infinix, itel, Samsung, Xiaomi, and fallback makers', () => {
    assert.equal(detectDeviceMaker('TECNO', 'TECNO MOBILE LIMITED'), 'tecno');
    assert.equal(detectDeviceMaker('Infinix', 'Infinix'), 'infinix');
    assert.equal(detectDeviceMaker('itel', 'itel'), 'itel');
    assert.equal(detectDeviceMaker('samsung', 'samsung'), 'samsung');
    assert.equal(detectDeviceMaker('Redmi', 'Xiaomi'), 'xiaomi');
    assert.equal(detectDeviceMaker('Nokia', 'HMD Global'), 'other');

    assert.equal(getDeviceMakerSteps('tecno', 'sw').length, 3);
    assert.equal(getDeviceMakerSteps('tecno', 'en').length, 3);

    const now = 1_700_000_000_000;
    assert.equal(isAlertTestStale(null, now), true);
    assert.equal(isAlertTestStale(new Date(now - ALERT_TEST_STALE_MS - 1000).toISOString(), now), true);
    assert.equal(isAlertTestStale(new Date(now - ALERT_TEST_STALE_MS + 60_000).toISOString(), now), false);
  });

  await check('kitchen ticket HTML supports 58mm and 80mm thermal layouts in EN and SW', () => {
    const sampleOrder: any = {
      id: 'ord_1',
      orderNumber: 'MLO-9501',
      fulfillmentType: 'Takeaway',
      createdAt: '2026-12-20T12:00:00Z',
      items: [{ quantity: 2, itemNameSnapshot: 'Chips Mayai' }],
    };
    const html58 = buildKitchenTicketHtml(sampleOrder, 'Mama Amina', 'sw', 58);
    const html80 = buildKitchenTicketHtml(sampleOrder, 'Mama Amina', 'en', 80);
    assert.match(html58, /58mm/);
    assert.match(html58, /9501/);
    assert.match(html80, /80mm/);
    assert.match(html80, /TAKEAWAY/);
  });

  await check('all P9-5 battery guide & kitchen alert i18n keys exist in EN and SW', () => {
    const enKeys = Object.keys(COMMON_EN).filter(
      (k) => k.startsWith('portal.batteryGuide.') || k.startsWith('portal.alertsSettings.')
    );
    assert(enKeys.length >= 14, 'Expected at least 14 P9-5 i18n keys');
    for (const k of enKeys) {
      assert(COMMON_SW[k], `Missing SW translation for ${k}`);
    }
  });

  return { passed, failed };
}
