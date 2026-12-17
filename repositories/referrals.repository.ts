import { supabase } from '../lib/supabase';

export interface ReferralVoucherItem {
  id: string;
  code: string;
  discount_fixed_tzs: number;
  min_subtotal_tzs: number;
  ends_at: string;
  title_en: string | null;
  title_sw: string | null;
}

export interface CustomerReferralItem {
  id: string;
  status: 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';
  created_at: string;
  rewarded_at: string | null;
}

export interface ReferralSummaryResponse {
  code: string;
  can_apply_code: boolean;
  settings: {
    friend_tzs: number;
    referrer_tzs: number;
    min_order_tzs: number;
  };
  referrals: CustomerReferralItem[];
  vouchers: ReferralVoucherItem[];
}

export interface ApplyReferralResponse {
  ok: boolean;
  status?: string;
  message?: string;
  voucher_id?: string;
  voucher_code?: string;
  amount_tzs?: number;
  min_order_tzs?: number;
}

export interface AdminReferralRow {
  id: string;
  referral_code: string;
  status: 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';
  reject_reason: string | null;
  qualifying_order_id: string | null;
  referrer_user_id: string;
  referrer_name: string | null;
  referred_user_id: string;
  referred_name: string | null;
  created_at: string;
  qualified_at: string | null;
  rewarded_at: string | null;
  rejected_at: string | null;
}

export interface AdminReferralSettings {
  referral_friend_tzs: number;
  referral_referrer_tzs: number;
  referral_min_order_tzs: number;
}

export const ReferralsRepository = {
  async getMySummary(): Promise<ReferralSummaryResponse> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_my_referral_summary_secure');
    if (error) throw new Error(error.message);
    return data as ReferralSummaryResponse;
  },

  async applyCode(code: string): Promise<ApplyReferralResponse> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('apply_referral_code_secure', {
      p_code: code,
    });
    if (error) throw new Error(error.message);
    return data as ApplyReferralResponse;
  },

  async adminListReferrals(
    status?: string | null,
    limit = 50,
    offset = 0
  ): Promise<{ referrals: AdminReferralRow[]; total: number; settings: AdminReferralSettings }> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_list_referrals_secure', {
      p_status: status || null,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw new Error(error.message);
    return data as { referrals: AdminReferralRow[]; total: number; settings: AdminReferralSettings };
  },

  async adminUpdateSettings(
    friendTzs: number,
    referrerTzs: number,
    minOrderTzs: number
  ): Promise<AdminReferralSettings> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_update_referral_settings_secure', {
      p_friend_tzs: friendTzs,
      p_referrer_tzs: referrerTzs,
      p_min_order_tzs: minOrderTzs,
    });
    if (error) throw new Error(error.message);
    return data as AdminReferralSettings;
  },
};
