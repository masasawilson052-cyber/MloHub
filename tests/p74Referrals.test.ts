import assert from 'node:assert/strict';
import {
  extractReferralCodeFromUrl,
  buildReferralShareLink,
  buildWhatsAppInviteUrl,
  normalizeReferralCode,
} from '../utils/referralDeepLink';
import { createTestHarness, SuiteResult } from './harness';

export function runP74ReferralsTests(): SuiteResult {
  const h = createTestHarness('Prompt P7-4: Referrals Deep Link & WhatsApp Share');

  h.test('Valid codes normalize and reject 0/O/1/I', () => {
    assert.equal(normalizeReferralCode(' ab23cd45 '), 'AB23CD45');
    assert.equal(normalizeReferralCode('AB01OI'), null);
    assert.equal(normalizeReferralCode('ABC'), null);
  });

  h.test('Deep-link ?ref=CODE extraction works and rejects invalid codes', () => {
    assert.equal(extractReferralCodeFromUrl('https://mlohub.app/?ref=xy78km9p'), 'XY78KM9P');
    assert.equal(extractReferralCodeFromUrl('mlohub://invite?foo=1&ref=ABCD2345#top'), 'ABCD2345');
    assert.equal(extractReferralCodeFromUrl('https://mlohub.app/?ref=000000'), null);
  });

  h.test('WhatsApp URL in EN and SW includes ?ref=CODE', () => {
    const link = buildReferralShareLink('XY78KM9P');
    assert.equal(link, 'https://mlohub.app/?ref=XY78KM9P');

    const waEn = buildWhatsAppInviteUrl('XY78KM9P', 'en', 2000, 8000);
    assert.ok(waEn.startsWith('https://wa.me/?text='));
    assert.ok(decodeURIComponent(waEn).includes('XY78KM9P'));
    assert.ok(decodeURIComponent(waEn).includes('2,000'));
    assert.ok(decodeURIComponent(waEn).includes('https://mlohub.app/?ref=XY78KM9P'));

    const waSw = buildWhatsAppInviteUrl('XY78KM9P', 'sw', 2000, 8000);
    assert.ok(decodeURIComponent(waSw).includes('punguzo la TZS 2,000'));
    assert.ok(decodeURIComponent(waSw).includes('https://mlohub.app/?ref=XY78KM9P'));
  });

  return h.summary();
}
