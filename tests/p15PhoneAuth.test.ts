import fs from 'node:fs';
import path from 'node:path';
import { PHONE_AUTH_EN } from '../i18n/phoneAuth.en';
import { PHONE_AUTH_SW } from '../i18n/phoneAuth.sw';
import { normalizeCustomerPhoneInput } from '../services/phoneAuth.service';

export async function runP15PhoneAuthSuite(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ ${label}`);
    }
  };

  console.log('\n=== Prompt P1-5: Phone-First Customer Auth Suite ===');

  // 1. i18n parity
  const enKeys = Object.keys(PHONE_AUTH_EN).sort();
  const swKeys = Object.keys(PHONE_AUTH_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `PHONE_AUTH_EN and PHONE_AUTH_SW have exact key parity (${enKeys.length} keys)`
  );
  assert(
    PHONE_AUTH_SW.phoneAuthStep1Title.includes('namba yako ya simu') &&
      PHONE_AUTH_SW.phoneAuthStep2Title.includes('tarakimu 6') &&
      PHONE_AUTH_SW.phoneAuthStep3Title.includes('jina lako'),
    'All 3 phone auth steps have Swahili titles'
  );

  // 2. Phone normalization
  assert(normalizeCustomerPhoneInput('0754 123 456') === '+255754123456', 'Accepts 07... format');
  assert(normalizeCustomerPhoneInput('0655123456') === '+255655123456', 'Accepts 06... format');
  assert(normalizeCustomerPhoneInput('255712123456') === '+255712123456', 'Accepts 255... format');
  assert(normalizeCustomerPhoneInput('+255784123456') === '+255784123456', 'Accepts +255... format');
  assert(normalizeCustomerPhoneInput('754123456') === '+255754123456', 'Accepts 9-digit local format');
  assert(normalizeCustomerPhoneInput('12345') === null, 'Rejects invalid phone number');

  // 3. File size limits (< 400 lines)
  const files = [
    'app/auth/index.tsx',
    'app/auth/login.tsx',
    'app/auth/register-customer.tsx',
    'components/auth/PhoneNumberStep.tsx',
    'components/auth/CodeStep.tsx',
    'components/auth/NameStep.tsx',
    'components/auth/CodeBoxes.tsx',
    'components/auth/PhoneAuthFlow.tsx',
    'components/auth/LinkPhoneModal.tsx',
    'components/auth/EmailPasswordLoginCard.tsx',
    'services/phoneAuth.service.ts',
    'hooks/usePhoneLoginSwitch.ts',
    'supabase/functions/send-sms-hook/index.ts',
  ];
  for (const rel of files) {
    const abs = path.join(process.cwd(), rel);
    const exists = fs.existsSync(abs);
    assert(exists, `${rel} exists`);
    if (exists) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines <= 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  // 4. Structural guarantees
  const regSrc = fs.readFileSync(path.join(process.cwd(), 'app/auth/register-customer.tsx'), 'utf8');
  const phoneRouteSrc = fs.readFileSync(path.join(process.cwd(), 'app/auth/phone.tsx'), 'utf8');
  assert(
    (regSrc.includes('/auth/phone') || regSrc.includes('PhoneAuthFlow')) &&
      phoneRouteSrc.includes('usePhoneSignIn') &&
      !regSrc.includes('confirmPassword') &&
      !phoneRouteSrc.includes('confirmPassword'),
    'register-customer.tsx redirects to /auth/phone using usePhoneSignIn with no confirmPassword form'
  );

  const codeSrc = fs.readFileSync(path.join(process.cwd(), 'components/auth/CodeBoxes.tsx'), 'utf8');
  assert(
    codeSrc.includes('autoComplete="sms-otp"') && codeSrc.includes('textContentType="oneTimeCode"'),
    'CodeBoxes sets autoComplete="sms-otp" and iOS oneTimeCode'
  );

  const switchSrc = fs.readFileSync(path.join(process.cwd(), 'hooks/usePhoneLoginSwitch.ts'), 'utf8');
  assert(
    switchSrc.includes('getPublicSwitches') && !switchSrc.includes('EXPO_PUBLIC_'),
    'usePhoneLoginSwitch reads phone_login_enabled from get_public_platform_switches (no EXPO_PUBLIC_)'
  );

  const hookSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/send-sms-hook/index.ts'),
    'utf8'
  );
  const smsTemplateSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/send-sms-hook/smsTemplate.ts'),
    'utf8'
  );
  assert(
    hookSrc.includes('SEND_SMS_HOOK_SECRET') &&
      hookSrc.includes('webhook-signature') &&
      hookSrc.includes('maxHits: 5') &&
      smsTemplateSrc.includes('Nambari yako ya kuthibitisha ni') &&
      smsTemplateSrc.includes('Never share it.'),
    'send-sms-hook verifies Standard Webhooks signature, limits 5/hour per phone, and sends EN/SW copy'
  );

  const checkoutHookSrc = fs.readFileSync(
    path.join(process.cwd(), 'components/checkout/useCheckoutState.ts'),
    'utf8'
  );
  const checkoutScreenSrc = fs.readFileSync(
    path.join(process.cwd(), 'app/checkout.tsx'),
    'utf8'
  );
  assert(
    checkoutHookSrc.includes('isPhoneVerified') && checkoutScreenSrc.includes('LinkPhoneModal'),
    'Checkout enforces verified phone on account via LinkPhoneModal'
  );

  return { passed, failed };
}
