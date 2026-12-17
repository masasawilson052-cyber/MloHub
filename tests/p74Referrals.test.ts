import assert from 'node:assert/strict';
import {
  extractReferralCodeFromUrl,
  buildReferralShareLink,
  buildWhatsAppInviteUrl,
  normalizeReferralCode,
} from '../utils/referralDeepLink';

export function runP74ReferralsTests(): void {
  // 1. Valid codes normalize and reject 0/O/1/I
  assert.equal(normalizeReferralCode(' ab23cd45 '), 'AB23CD45');
  assert.equal(normalizeReferralCode('AB01OI'), null);
  assert.equal(normalizeReferralCode('ABC'), null);

  // 2. Deep-link extraction
  assert.equal(extractReferralCodeFromUrl('https://mlohub.app/?ref=xy78km9p'), 'XY78KM9P');
  assert.equal(extractReferralCodeFromUrl('mlohub://invite?foo=1&ref=ABCD2345#top'), 'ABCD2345');
  assert.equal(extractReferralCodeFromUrl('https://mlohub.app/?ref=000000'), null);

  // 3. WhatsApp URL in EN and SW contains ?ref=CODE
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

  console.log('Prompt P7-4 Suite: 3 passed, 0 failed.');
}
