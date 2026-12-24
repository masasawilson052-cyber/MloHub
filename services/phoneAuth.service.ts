import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { log } from '../lib/log';
import { normalizeTanzaniaPhone, isValidTanzaniaPhone } from '../utils/phone';

export interface SendPhoneOtpResult {
  ok: boolean;
  e164Phone?: string;
  conflictWithEmailAccount?: boolean;
  rateLimited?: boolean;
  providerUnavailable?: boolean;
  error?: string;
}

export function isSmsProviderConfigError(rawMessage?: string | null): boolean {
  const msg = String(rawMessage || '').toLowerCase();
  return /unsupported phone provider|phone_provider_disabled|sms provider|sms_send_failed|twilio|provider not configured|hook.*secret|unexpected_failure|supabase_not_configured/.test(
    msg
  );
}

/**
 * Formats a Tanzanian local mobile number as you type: 700 000 001 / 712 345 678.
 */
export function formatTanzaniaLocalPhoneInput(raw: string): string {
  let digits = (raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('255') && digits.length > 9) {
    digits = digits.slice(3);
  } else if (digits.startsWith('0') && digits.length > 1) {
    digits = digits.slice(1);
  }
  digits = digits.slice(0, 9);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export interface VerifyPhoneOtpResult {
  ok: boolean;
  userId?: string;
  needsProfileSetup?: boolean;
  errorCode?: 'CODE_MISMATCH' | 'CODE_EXPIRED' | 'RATE_LIMITED' | 'INVALID_CODE_LENGTH' | 'UNKNOWN';
  error?: string;
}

export function mapPhoneOtpVerifyError(
  rawMessage?: string | null
): 'CODE_MISMATCH' | 'CODE_EXPIRED' | 'RATE_LIMITED' | 'UNKNOWN' {
  const msg = String(rawMessage || '').toLowerCase();
  if (/rate|too many|limit/.test(msg)) return 'RATE_LIMITED';
  if (/expired|timeout/.test(msg)) return 'CODE_EXPIRED';
  if (/invalid|mismatch|wrong|incorrect|token/.test(msg)) return 'CODE_MISMATCH';
  return 'UNKNOWN';
}

export interface CompleteProfileResult {
  ok: boolean;
  error?: string;
}

/**
 * Normalizes any Tanzanian mobile input (07..., 06..., 255..., +255..., 7..., 6...)
 * into E.164 (+255XXXXXXXXX). Returns null when invalid.
 */
export function normalizeCustomerPhoneInput(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^0-9]/g, '');
  let candidate = trimmed;
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    candidate = `+255${digits}`;
  }
  if (!isValidTanzaniaPhone(candidate)) return null;
  return normalizeTanzaniaPhone(candidate);
}

/**
 * Checks if a phone already belongs to an existing email-registered account
 * so we never create a duplicate person.
 */
export async function checkPhoneEmailAccountConflict(e164Phone: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const { data, error } = await supabase.rpc('check_phone_belongs_to_email_account', {
      p_phone: e164Phone,
    });
    if (error) return false;
    return Boolean((data as any)?.has_email_account);
  } catch {
    return false;
  }
}

/**
 * Step 1: Send 6-digit SMS OTP via Supabase Phone Auth (routed through send-sms-hook).
 */
export async function sendPhoneLoginOtp(
  rawPhone: string,
  language: 'en' | 'sw',
  captchaToken?: string | null
): Promise<SendPhoneOtpResult> {
  const e164Phone = normalizeCustomerPhoneInput(rawPhone);
  if (!e164Phone) {
    return { ok: false, error: 'INVALID_PHONE' };
  }
  if (!isSupabaseConfigured()) {
    log.warn('MH-AUTH-SMS-PROVIDER', { reason: 'supabase_not_configured' });
    return { ok: false, providerUnavailable: true, error: 'MH-AUTH-SMS-PROVIDER' };
  }

  const hasConflict = await checkPhoneEmailAccountConflict(e164Phone);
  if (hasConflict) {
    return { ok: false, e164Phone, conflictWithEmailAccount: true };
  }

  const { error } = await supabase.auth.signInWithOtp({
    phone: e164Phone,
    options: {
      shouldCreateUser: true,
      ...(captchaToken ? { captchaToken } : {}),
      data: {
        language,
        account_type: 'CUSTOMER',
      },
    },
  });

  if (error) {
    const msg = error.message || '';
    const rateLimited =
      error.status === 429 || /rate|too many|limit|hour/i.test(msg);
    if (!rateLimited && isSmsProviderConfigError(msg)) {
      log.warn('MH-AUTH-SMS-PROVIDER', { status: error.status ?? null, raw: msg });
      return { ok: false, e164Phone, providerUnavailable: true, error: 'MH-AUTH-SMS-PROVIDER' };
    }
    return { ok: false, e164Phone, rateLimited, error: msg };
  }

  return { ok: true, e164Phone };
}

/**
 * Step 2: Verify 6-digit SMS code.
 */
export async function verifyPhoneLoginOtp(
  e164Phone: string,
  code: string
): Promise<VerifyPhoneOtpResult> {
  const cleanCode = (code || '').replace(/[^0-9]/g, '');
  if (cleanCode.length !== 6) {
    return { ok: false, error: 'INVALID_CODE_LENGTH' };
  }
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'SUPABASE_NOT_CONFIGURED' };
  }

  const { data, error } = await supabase.auth.verifyOtp({
    phone: e164Phone,
    token: cleanCode,
    type: 'sms',
  });

  if (error || !data?.user) {
    const errMsg = error?.message || 'INVALID_CODE';
    return { ok: false, errorCode: mapPhoneOtpVerifyError(errMsg), error: errMsg };
  }

  // Check whether this user still needs Step 3 (full_name missing)
  let needsProfileSetup = false;
  try {
    const { data: prof } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', data.user.id)
      .maybeSingle();
    const fullName = String((prof as any)?.full_name || '').trim();
    needsProfileSetup = fullName.length < 2;
  } catch {
    needsProfileSetup = false;
  }

  return {
    ok: true,
    userId: data.user.id,
    needsProfileSetup,
  };
}

/**
 * Step 3: Save new customer's required name & optional email.
 */
export async function completeCustomerPhoneProfile(
  fullName: string,
  email?: string
): Promise<CompleteProfileResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'SUPABASE_NOT_CONFIGURED' };
  }
  const { error } = await supabase.rpc('complete_customer_phone_profile', {
    p_full_name: fullName.trim(),
    p_email: email && email.trim() ? email.trim().toLowerCase() : null,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Link phone for an existing authenticated email account (updateUser phone).
 */
export async function requestPhoneLinkOtp(rawPhone: string): Promise<SendPhoneOtpResult> {
  const e164Phone = normalizeCustomerPhoneInput(rawPhone);
  if (!e164Phone) {
    return { ok: false, error: 'INVALID_PHONE' };
  }
  if (!isSupabaseConfigured()) {
    log.warn('MH-AUTH-SMS-PROVIDER', { reason: 'supabase_not_configured' });
    return { ok: false, providerUnavailable: true, error: 'MH-AUTH-SMS-PROVIDER' };
  }

  const { error } = await supabase.auth.updateUser({ phone: e164Phone });
  if (error) {
    const msg = error.message || '';
    const rateLimited = error.status === 429 || /rate|too many|limit/i.test(msg);
    return { ok: false, e164Phone, rateLimited, error: msg };
  }
  return { ok: true, e164Phone };
}

/**
 * Verify phone_change OTP for an existing authenticated email account.
 */
export async function verifyPhoneLinkOtp(
  e164Phone: string,
  code: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanCode = (code || '').replace(/[^0-9]/g, '');
  if (cleanCode.length !== 6) {
    return { ok: false, error: 'INVALID_CODE_LENGTH' };
  }
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'SUPABASE_NOT_CONFIGURED' };
  }

  const { error } = await supabase.auth.verifyOtp({
    phone: e164Phone,
    token: cleanCode,
    type: 'phone_change',
  });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
