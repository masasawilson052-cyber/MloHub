export interface StagingTestOtpInput {
  phoneE164: string;
  appEnv: string | undefined;
  supabaseUrl: string | undefined;
  productionRef: string;
  testPhonesRaw: string | undefined;
  testOtp: string | undefined;
}

export type StagingTestOtpResult =
  | { enabled: true; otp: string }
  | { enabled: false; reason: 'NOT_STAGING_ENV' | 'PRODUCTION_REF' | 'NOT_CONFIGURED' | 'PHONE_NOT_LISTED' };

export const DEFAULT_PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';

/**
 * Resolves whether a phone number is eligible for the staging-only test OTP path.
 * Strictly refuses when running on the production project ref or when APP_ENV !== 'staging'.
 */
export function resolveStagingTestOtp(input: StagingTestOtpInput): StagingTestOtpResult {
  const prodRef = (input.productionRef || DEFAULT_PRODUCTION_REF).trim().toLowerCase();
  const url = (input.supabaseUrl || '').trim().toLowerCase();
  if (prodRef && url.includes(prodRef)) {
    return { enabled: false, reason: 'PRODUCTION_REF' };
  }

  const env = (input.appEnv || '').trim().toLowerCase();
  if (env !== 'staging') {
    return { enabled: false, reason: 'NOT_STAGING_ENV' };
  }

  const rawPhones = (input.testPhonesRaw || '').trim();
  const otp = (input.testOtp || '').trim();
  if (!rawPhones || !/^\d{6}$/.test(otp)) {
    return { enabled: false, reason: 'NOT_CONFIGURED' };
  }

  const allowed = rawPhones
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!allowed.includes(input.phoneE164.trim())) {
    return { enabled: false, reason: 'PHONE_NOT_LISTED' };
  }

  return { enabled: true, otp };
}
