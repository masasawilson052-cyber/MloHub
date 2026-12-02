import { supabase, isSupabaseConfigured } from '../lib/supabase';

export function normalizeTanzaniaPhone(raw: string): string | null {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('255') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `+255${digits.slice(1)}`;
  if (digits.length === 9 && /^[67]/.test(digits)) return `+255${digits}`;
  return null;
}

export interface SendSignupOtpResult {
  success: boolean;
  carrierName?: string;
  maskedPhone?: string;
  message?: string;
  cooldownRemainingSeconds?: number;
  error?: string;
}

export interface VerifySignupOtpResult {
  success: boolean;
  phoneVerifiedAt?: string;
  accountExists?: boolean;
  attemptsRemaining?: number;
  isLockedOut?: boolean;
  message?: string;
  error?: string;
}

export const RestaurantSignupOtpService = {
  async sendOtp(phone: string, language: 'en' | 'sw' = 'sw'): Promise<SendSignupOtpResult> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Verification service is not configured.' };
    }
    const normalized = normalizeTanzaniaPhone(phone);
    if (!normalized) {
      return {
        success: false,
        error:
          language === 'sw'
            ? 'Ingiza namba sahihi ya simu ya Tanzania (mfano 0712 345 678).'
            : 'Enter a valid Tanzanian phone number (e.g. 0712 345 678).',
      };
    }

    const { data, error } = await supabase.functions.invoke('send-otp', {
      body: { phone: normalized, purpose: 'RESTAURANT_SIGNUP', language },
    });

    if (error) {
      let parsed: any = null;
      try {
        parsed = typeof (error as any).context?.json === 'function' ? await (error as any).context.json() : null;
      } catch {}
      return {
        success: false,
        error: parsed?.error || error.message || 'Failed to send verification code.',
        cooldownRemainingSeconds: parsed?.cooldownRemainingSeconds,
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || 'Failed to send verification code.',
        cooldownRemainingSeconds: data?.cooldownRemainingSeconds,
      };
    }

    return {
      success: true,
      carrierName: data.carrierName,
      maskedPhone: data.maskedPhone,
      message: data.message,
    };
  },

  async verifyOtp(phone: string, otp: string): Promise<VerifySignupOtpResult> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Verification service is not configured.' };
    }
    const normalized = normalizeTanzaniaPhone(phone);
    if (!normalized) {
      return { success: false, error: 'Invalid Tanzanian phone number.' };
    }

    const { data, error } = await supabase.functions.invoke('verify-otp', {
      body: { phone: normalized, otp: otp.trim(), purpose: 'RESTAURANT_SIGNUP' },
    });

    if (error) {
      let parsed: any = null;
      try {
        parsed = typeof (error as any).context?.json === 'function' ? await (error as any).context.json() : null;
      } catch {}
      return {
        success: false,
        error: parsed?.message || parsed?.error || error.message || 'Verification failed.',
        attemptsRemaining: parsed?.attemptsRemaining,
        isLockedOut: parsed?.isLockedOut,
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.message || data?.error || 'Incorrect verification code.',
        attemptsRemaining: data?.attemptsRemaining,
        isLockedOut: data?.isLockedOut,
      };
    }

    return {
      success: true,
      phoneVerifiedAt: data.phoneVerifiedAt,
      accountExists: Boolean(data.accountExists),
      message: data.message,
    };
  },
};
