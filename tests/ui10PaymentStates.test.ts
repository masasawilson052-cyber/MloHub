import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeRemainingSecondsFromCreatedAt,
  maskTanzaniaPhone,
  shouldShowNoMoneyTaken,
} from '../utils/paymentCountdown';
import {
  clearProviderDown,
  isProviderDown,
  markProviderDown,
} from '../utils/providerDownStore';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export async function runUi10PaymentStatesTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] ${name}:`, err);
    }
  }

  await check('UI-10: computeRemainingSecondsFromCreatedAt resumes from server created_at', () => {
    const baseNow = 1_700_000_000_000;
    const createdAt = new Date(baseNow - 45_000).toISOString();
    assert.equal(computeRemainingSecondsFromCreatedAt(createdAt, 120, baseNow), 75);
    const expiredAt = new Date(baseNow - 150_000).toISOString();
    assert.equal(computeRemainingSecondsFromCreatedAt(expiredAt, 120, baseNow), 0);
  });

  await check('UI-10: shouldShowNoMoneyTaken true only for FAILED/CANCELLED/EXPIRED without gateway success', () => {
    assert.equal(shouldShowNoMoneyTaken('FAILED', false), true);
    assert.equal(shouldShowNoMoneyTaken('CANCELLED', false), true);
    assert.equal(shouldShowNoMoneyTaken('EXPIRED', false), true);
    assert.equal(shouldShowNoMoneyTaken('PENDING', false), false);
    assert.equal(shouldShowNoMoneyTaken('PAID', false), false);
    assert.equal(shouldShowNoMoneyTaken('FAILED', true), false);
  });

  await check('UI-10: providerDownStore marks provider down and expires after 10 minutes', () => {
    clearProviderDown('MPESA');
    const now = 1_700_000_000_000;
    markProviderDown('MPESA', now);
    assert.equal(isProviderDown('MPESA', now + 60_000), true);
    assert.equal(isProviderDown('MPESA', now + 10 * 60 * 1000 + 1), false);
  });

  await check('UI-10: maskTanzaniaPhone masks middle digits cleanly', () => {
    assert.equal(maskTanzaniaPhone('+255754123321'), '+255 754 ••• 321');
    assert.equal(maskTanzaniaPhone('0754123321'), '+255 754 ••• 321');
  });

  await check('UI-10: app/pay/[orderId].tsx exists, PaymentWaiting/PaymentResult deleted, and duplicate_of_payment_id safety net intact', () => {
    const root = path.resolve(__dirname, '..');
    assert(fs.existsSync(path.join(root, 'app/pay/[orderId].tsx')), 'app/pay/[orderId].tsx exists');
    assert(!fs.existsSync(path.join(root, 'components/payment/PaymentWaiting.tsx')), 'PaymentWaiting.tsx deleted');
    assert(!fs.existsSync(path.join(root, 'components/payment/PaymentResult.tsx')), 'PaymentResult.tsx deleted');

    const flowSrc = fs.readFileSync(path.join(root, 'components/payment/usePaymentFlow.ts'), 'utf8');
    assert(flowSrc.includes('initialStep') && flowSrc.includes('supersedePending'), 'usePaymentFlow supports initialStep & supersedePending');
    assert(flowSrc.includes('needsBackOnlineConfirm'), 'usePaymentFlow requires confirmation after reconnect');

    const migrationsDir = path.join(root, 'supabase/migrations');
    const sqlFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'));
    const hasDuplicateGuard = sqlFiles.some((f) => {
      const content = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
      return content.includes('duplicate_of_payment_id') && content.includes('payment_review_cases');
    });
    assert(hasDuplicateGuard, 'confirm_payment_webhook_rpc duplicate_of_payment_id + payment_review_cases safety net exists in migrations');
  });

  await check('UI-10: EN and SW payment state copy populated', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'payWaitTitle', 'payWaitSentTo', 'payFailTitle', 'payFailNoMoneyTaken',
      'payFailStillChecking', 'payDownTitle', 'payOffTitle',
    ];
    for (const k of keys) {
      assert(DISCOVERY_EN[k].length > 0, `Missing EN ${k}`);
      assert(DISCOVERY_SW[k].length > 0, `Missing SW ${k}`);
    }
  });

  return { passed, failed };
}
