import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { DEFAULT_PRODUCTION_REF, resolveStagingTestOtp } from './stagingTestOtp.ts';

Deno.test('refuses staging test OTP path when running on production project ref', () => {
  const res = resolveStagingTestOtp({
    phoneE164: '+255700000001',
    appEnv: 'staging',
    supabaseUrl: `https://${DEFAULT_PRODUCTION_REF}.supabase.co`,
    productionRef: DEFAULT_PRODUCTION_REF,
    testPhonesRaw: '+255700000001',
    testOtp: '123456',
  });
  assertEquals(res, { enabled: false, reason: 'PRODUCTION_REF' });
});

Deno.test('refuses staging test OTP path when APP_ENV is not staging', () => {
  for (const appEnv of ['production', 'development', 'local', '', undefined]) {
    const res = resolveStagingTestOtp({
      phoneE164: '+255700000001',
      appEnv,
      supabaseUrl: 'https://kjyclojgzeepxksjyzuq.supabase.co',
      productionRef: DEFAULT_PRODUCTION_REF,
      testPhonesRaw: '+255700000001',
      testOtp: '123456',
    });
    assertEquals(res, { enabled: false, reason: 'NOT_STAGING_ENV' });
  }
});

Deno.test('allows listed test phone on staging ref with APP_ENV=staging', () => {
  const res = resolveStagingTestOtp({
    phoneE164: '+255700000001',
    appEnv: 'staging',
    supabaseUrl: 'https://kjyclojgzeepxksjyzuq.supabase.co',
    productionRef: DEFAULT_PRODUCTION_REF,
    testPhonesRaw: '+255700000001,+255700000002',
    testOtp: '246810',
  });
  assertEquals(res, { enabled: true, otp: '246810' });
});
