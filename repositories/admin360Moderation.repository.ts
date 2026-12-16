import { supabase } from '../lib/supabase';

export interface Customer360Data {
  profile: {
    id: string;
    full_name: string | null;
    masked_phone: string | null;
    masked_email: string | null;
    status: string;
    is_phone_verified: boolean;
    cash_blocked_until: string | null;
    created_at: string;
  };
  orders: Array<{
    id: string;
    order_number: string;
    restaurant_id: string;
    restaurant_name: string | null;
    status: string;
    payment_method: string | null;
    payment_status: string | null;
    total_tzs: number;
    created_at: string;
  }>;
  payments: Array<{
    id: string;
    order_id: string | null;
    amount_tzs: number;
    provider: string;
    status: string;
    receipt_number: string | null;
    created_at: string;
  }>;
  refunds: Array<{
    id: string;
    order_id: string | null;
    requested_amount_tzs: number;
    approved_amount_tzs: number | null;
    reason_code: string;
    status: string;
    requested_at: string;
  }>;
  support_cases: Array<{
    id: string;
    case_number: string;
    source: string;
    subject: string;
    status: string;
    created_at: string;
  }>;
  cash_incidents: Array<{
    id: string;
    order_id: string;
    reason_code: string;
    admin_waived: boolean;
    reported_at: string;
  }>;
  devices_count: number;
  internal_notes: Array<{
    id: string;
    note: string;
    created_at: string;
    author_name: string;
  }>;
  notification_preferences?: Array<{
    channel: string;
    category: string;
    enabled: boolean;
    quiet_hours_enabled: boolean;
    quiet_hours_start: string | null;
    quiet_hours_end: string | null;
    quiet_hours_timezone: string | null;
    updated_at: string;
  }>;
  marketing_consents?: Array<{
    channel: string;
    consented: boolean;
    consent_policy_version: string;
    consented_at: string | null;
    withdrawn_at: string | null;
  }>;
  notification_deliveries?: Array<{
    id: string;
    channel: string;
    status: string;
    reason: string | null;
    created_at: string;
  }>;
}

export interface Restaurant360Data {
  restaurant: {
    id: string;
    name: string;
    is_active: boolean;
    is_published: boolean;
    verification_status: string;
    cash_approved_by_admin: boolean;
    cash_suspended_for_debt: boolean;
    created_at: string;
  };
  rating: {
    average_rating: number;
    verified_review_count: number;
  };
  order_stats: {
    total_orders_30d: number;
    cancelled_orders_30d: number;
    decline_rate_pct: number;
  };
  open_cases: Array<{
    id: string;
    case_number: string;
    source: string;
    subject: string;
    status: string;
    created_at: string;
  }>;
  documents: Array<{
    doc_id: string;
    doc_source: 'VERIFICATION' | 'STORE_EVIDENCE';
    doc_type: string;
    status: string;
    rejection_reason: string | null;
    created_at: string;
  }>;
  staff: Array<{
    user_id: string;
    full_name: string;
    role: string;
    status: string;
    is_active: boolean;
  }>;
  online_devices: Array<{
    id: string;
    branch_id: string;
    branch_name: string;
    device_label: string;
    app_version: string;
    last_seen_at: string;
  }>;
  can_view_finance: boolean;
  finance: {
    balance: Record<string, unknown>;
    invoices: Array<{
      id: string;
      invoice_number: string;
      period_start: string;
      period_end: string;
      balance_due_tzs: number;
      status: string;
      issued_at: string;
    }>;
  } | null;
  internal_notes: Array<{
    id: string;
    note: string;
    created_at: string;
    author_name: string;
  }>;
  notification_preferences?: Array<{
    channel: string;
    category: string;
    enabled: boolean;
    quiet_hours_enabled: boolean;
    quiet_hours_start: string | null;
    quiet_hours_end: string | null;
    quiet_hours_timezone: string | null;
    updated_at: string;
  }>;
  marketing_consents?: Array<{
    channel: string;
    consented: boolean;
    consent_policy_version: string;
    consented_at: string | null;
    withdrawn_at: string | null;
  }>;
  notification_deliveries?: Array<{
    id: string;
    channel: string;
    status: string;
    reason: string | null;
    created_at: string;
  }>;
}

export interface ModerationQueueData {
  review_cases: Array<{
    case_id: string;
    review_id: string;
    case_status: string;
    priority: string;
    opened_reason: string;
    opened_at: string;
    resolution_code: string | null;
    restaurant_id: string;
    restaurant_name: string;
    customer_user_id: string;
    customer_name: string;
    rating: number;
    comment: string | null;
    visibility_status: string;
    moderation_status: string;
    open_reports_count: number;
    open_flags_count: number;
  }>;
  replies: Array<{
    response_id: string;
    review_id: string;
    restaurant_id: string;
    restaurant_name: string;
    body: string;
    status: string;
    updated_at: string;
    review_comment: string | null;
    review_rating: number;
  }>;
}

export interface TrustSignalsData {
  customer_high_refunds: Array<{ user_id: string; full_name: string; refund_count: number }>;
  customer_cash_incidents: Array<{ user_id: string; full_name: string; incident_count: number }>;
  shared_phones: Array<{ masked_phone: string; account_count: number; user_ids: string[] }>;
  shared_devices: Array<{ device_hint: string; account_count: number; user_ids: string[] }>;
  restaurant_high_decline: Array<{
    restaurant_id: string;
    restaurant_name: string;
    total_orders: number;
    cancelled_orders: number;
    decline_rate_pct: number;
  }>;
  restaurant_cash_debt: Array<{
    restaurant_id: string;
    restaurant_name: string;
    owed_tzs: number;
    max_owed_tzs: number;
  }>;
}

export async function fetchCustomer360(userId: string): Promise<Customer360Data> {
  const { data, error } = await supabase.rpc('get_admin_customer_360', { p_user_id: userId });
  if (error) throw error;
  return data as Customer360Data;
}

export async function revealCustomer360Pii(userId: string, reason: string) {
  const { data, error } = await supabase.rpc('reveal_customer_360_pii_secure', {
    p_user_id: userId,
    p_reason: reason,
  });
  if (error) throw error;
  return data as { user_id: string; full_name: string | null; phone: string | null; email: string | null };
}

export async function suspendCustomerSecure(userId: string, shouldSuspend: boolean, reason: string) {
  const { data, error } = await supabase.rpc('suspend_user_profile_secure', {
    p_user_id: userId,
    p_should_suspend: shouldSuspend,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function blockCustomerCashSecure(userId: string, blockDays: number, reason: string) {
  const { data, error } = await supabase.rpc('block_customer_cash_secure', {
    p_user_id: userId,
    p_block_days: blockDays,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function add360InternalNote(targetType: 'CUSTOMER' | 'RESTAURANT', targetId: string, note: string) {
  const { data, error } = await supabase.rpc('add_360_internal_note_secure', {
    p_target_type: targetType,
    p_target_id: targetId,
    p_note: note,
  });
  if (error) throw error;
  return data;
}

export async function fetchRestaurant360(restaurantId: string): Promise<Restaurant360Data> {
  const { data, error } = await supabase.rpc('get_admin_restaurant_360', { p_restaurant_id: restaurantId });
  if (error) throw error;
  return data as Restaurant360Data;
}

export async function getRestaurantDocumentSignedUrl(
  docSource: 'VERIFICATION' | 'STORE_EVIDENCE',
  docId: string,
  reason = 'Verification review',
): Promise<string> {
  const { data, error } = await supabase.rpc('log_restaurant_document_access_secure', {
    p_doc_source: docSource,
    p_doc_id: docId,
    p_reason: reason,
  });
  if (error) throw error;
  const info = data as { bucket: string; storage_path: string; expires_in_seconds: number };
  const { data: signed, error: signErr } = await supabase.storage
    .from(info.bucket)
    .createSignedUrl(info.storage_path, info.expires_in_seconds || 300);
  if (signErr || !signed?.signedUrl) throw signErr ?? new Error('Unable to create signed URL');
  return signed.signedUrl;
}

export async function reactivateRestaurantSecure(restaurantId: string, reason: string) {
  const { data, error } = await supabase.rpc('reactivate_restaurant_secure', {
    p_restaurant_id: restaurantId,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function suspendRestaurantSecure(restaurantId: string, reason: string) {
  const { data, error } = await supabase.rpc('suspend_restaurant_secure', {
    p_restaurant_id: restaurantId,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function fetchModerationQueue(status: 'OPEN' | 'RESOLVED' | 'ALL' = 'OPEN'): Promise<ModerationQueueData> {
  const { data, error } = await supabase.rpc('get_admin_moderation_queue', { p_status: status, p_limit: 50 });
  if (error) throw error;
  return data as ModerationQueueData;
}

export async function moderateReviewSecure(
  reviewId: string,
  outcome: 'KEEP_PUBLISHED' | 'HIDE_PENDING_REVIEW' | 'REMOVE_POLICY' | 'RESTORE',
  notes?: string,
) {
  const { data, error } = await supabase.rpc('moderate_review_secure', {
    p_review_id: reviewId,
    p_outcome: outcome,
    p_notes: notes ?? null,
  });
  if (error) throw error;
  return data;
}

export async function moderateReviewReplySecure(responseId: string, action: 'HIDE' | 'RESTORE', notes?: string) {
  const { data, error } = await supabase.rpc('moderate_review_reply_secure', {
    p_response_id: responseId,
    p_action: action,
    p_notes: notes ?? null,
  });
  if (error) throw error;
  return data;
}

export async function fetchTrustSignals(): Promise<TrustSignalsData> {
  const { data, error } = await supabase.rpc('get_admin_trust_signals');
  if (error) throw error;
  return data as TrustSignalsData;
}
