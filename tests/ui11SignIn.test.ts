import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  mapPhoneOtpVerifyError,
  normalizeCustomerPhoneInput,
} from '../services/phoneAuth.service';
import { isFeatureFlagActive, setActiveFeatureFlagsForTest } from '../lib/featureFlags';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export async function runUi11SignInTests(): Promise<{ passed: number; failed: number }> {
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

  await check('UI-11: normalizeCustomerPhoneInput accepts 9-digit, 07xx, and +255 formats', () => {
    assert.equal(normalizeCustomerPhoneInput('754 123 321'), '+255754123321');
    assert.equal(normalizeCustomerPhoneInput('0754123321'), '+255754123321');
    assert.equal(normalizeCustomerPhoneInput('+255754123321'), '+255754123321');
    assert.equal(normalizeCustomerPhoneInput('12345'), null);
  });

  await check('UI-11: mapPhoneOtpVerifyError maps GoTrue messages to stable codes', () => {
    assert.equal(mapPhoneOtpVerifyError('Token has expired or is invalid'), 'CODE_EXPIRED');
    assert.equal(mapPhoneOtpVerifyError('Invalid OTP token'), 'CODE_MISMATCH');
    assert.equal(mapPhoneOtpVerifyError('Too many requests, rate limit'), 'RATE_LIMITED');
  });

  await check('UI-11: otp_whatsapp and otp_voice feature flags default off', () => {
    setActiveFeatureFlagsForTest([]);
    assert.equal(isFeatureFlagActive('otp_whatsapp'), false);
    assert.equal(isFeatureFlagActive('otp_voice'), false);
  });

  await check('UI-11: app/auth/phone.tsx, SignInSheet, and Web captchaToken wiring exist; legacy CheckoutSignInPanel & WelcomeSheet removed', () => {
    const root = path.resolve(__dirname, '..');
    assert(fs.existsSync(path.join(root, 'app/auth/phone.tsx')), 'app/auth/phone.tsx exists');
    assert(!fs.existsSync(path.join(root, 'components/checkout/CheckoutSignInPanel.tsx')), 'CheckoutSignInPanel deleted');
    assert(!fs.existsSync(path.join(root, 'components/WelcomeSheet.tsx')), 'WelcomeSheet deleted');

    const regRedirect = fs.readFileSync(path.join(root, 'app/auth/register-customer.tsx'), 'utf8');
    assert(regRedirect.includes('/auth/phone'), 'register-customer redirects to /auth/phone');

    const authSvc = fs.readFileSync(path.join(root, 'services/phoneAuth.service.ts'), 'utf8');
    assert(authSvc.includes('captchaToken'), 'sendPhoneLoginOtp passes captchaToken');

    const hookSrc = fs.readFileSync(path.join(root, 'components/auth/usePhoneSignIn.ts'), 'utf8');
    assert(hookSrc.includes('OTPCredential') && hookSrc.includes('verifyingLockRef'), 'WebOTP + single-verify lock present');

    const welcomeSrc = fs.readFileSync(path.join(root, 'app/auth/index.tsx'), 'utf8');
    assert(welcomeSrc.includes('isPartnerOnlyApp'), 'Partner variant guarded out of customer welcome');
  });

  await check('UI-11: EN and SW sign-in copy populated including Karibu tena greeting', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'authWelcomeHeadline', 'authPhoneTitle', 'authCodeTitle', 'authNameTitle',
      'authSheetTitle', 'authBackGreeting', 'authCodeWrong', 'authNoCodeTitle',
    ];
    for (const k of keys) {
      assert(DISCOVERY_EN[k].length > 0, `Missing EN ${k}`);
      assert(DISCOVERY_SW[k].length > 0, `Missing SW ${k}`);
    }
    assert.match(DISCOVERY_EN.authBackGreeting, /Karibu tena/);
  });

  return { passed, failed };
}
