import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type OrderIssueType =
  | 'MISSING_ITEMS'
  | 'WRONG_ITEMS'
  | 'QUALITY'
  | 'LATE'
  | 'NEVER_ARRIVED'
  | 'PAID_NOT_CONFIRMED'
  | 'OTHER';

export type OrderIssueStatus =
  | 'OPEN'
  | 'RESTAURANT_RESPONDED'
  | 'REFUND_REQUESTED'
  | 'RESOLVED'
  | 'DECLINED'
  | 'ESCALATED';

export interface OrderIssueItem {
  order_item_id: string;
  item_name?: string;
  quantity: number;
  unit_price_tzs?: number;
  line_total_tzs?: number;
}

export interface OrderIssue {
  id: string;
  order_id: string;
  customer_id: string;
  restaurant_id: string;
  issue_type: OrderIssueType;
  items: OrderIssueItem[];
  description?: string | null;
  photo_path?: string | null;
  claim_amount_tzs: number;
  status: OrderIssueStatus;
  restaurant_response_action?: 'REFUND_ITEMS' | 'REFUND_FULL' | 'DECLINE' | null;
  restaurant_note?: string | null;
  restaurant_responded_at?: string | null;
  admin_resolution_action?: string | null;
  admin_resolution_amount_tzs?: number | null;
  admin_resolution_responsibility?: string | null;
  admin_note?: string | null;
  admin_resolved_at?: string | null;
  refund_request_id?: string | null;
  created_at: string;
  updated_at: string;
}

export class OrderIssuesRepository {
  public static async createIssue(params: {
    orderId: string;
    issueType: OrderIssueType;
    items?: Array<{ order_item_id: string; quantity: number }>;
    description?: string;
    photoPath?: string;
  }): Promise<{ success: boolean; issueId: string; status: string; claimAmountTzs: number }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase client not configured.');

    const { data, error } = await supabase.rpc('create_order_issue_secure', {
      p_order_id: params.orderId,
      p_issue_type: params.issueType,
      p_items: params.items || [],
      p_description: params.description || null,
      p_photo_path: params.photoPath || null,
    });

    if (error) {
      log.error('OrderIssuesRepository.createIssue error:', error.message);
      throw new Error(error.message);
    }

    return {
      success: Boolean(data?.success),
      issueId: data?.issue_id,
      status: data?.status || 'OPEN',
      claimAmountTzs: Number(data?.claim_amount_tzs || 0),
    };
  }

  public static async getIssueForOrder(orderId: string): Promise<OrderIssue | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('order_issues')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      log.error('OrderIssuesRepository.getIssueForOrder error:', error.message);
      return null;
    }

    return (data as OrderIssue) || null;
  }

  public static async respondIssue(params: {
    issueId: string;
    action: 'REFUND_ITEMS' | 'REFUND_FULL' | 'DECLINE';
    note?: string;
  }): Promise<{ success: boolean; issueId: string; status: string; refundRequestId?: string | null }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase client not configured.');

    const { data, error } = await supabase.rpc('respond_order_issue_secure', {
      p_issue_id: params.issueId,
      p_action: params.action,
      p_note: params.note || null,
    });

    if (error) {
      log.error('OrderIssuesRepository.respondIssue error:', error.message);
      throw new Error(error.message);
    }

    return {
      success: Boolean(data?.success),
      issueId: data?.issue_id,
      status: data?.status,
      refundRequestId: data?.refund_request_id || null,
    };
  }

  public static async requestReview(issueId: string): Promise<{ success: boolean; issueId: string; status: string }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase client not configured.');

    const { data, error } = await supabase.rpc('request_issue_review_secure', {
      p_issue_id: issueId,
    });

    if (error) {
      log.error('OrderIssuesRepository.requestReview error:', error.message);
      throw new Error(error.message);
    }

    return {
      success: Boolean(data?.success),
      issueId: data?.issue_id,
      status: data?.status || 'ESCALATED',
    };
  }

  public static async getPhotoSignedUrl(photoPath: string): Promise<string | null> {
    if (!isSupabaseConfigured() || !photoPath) return null;

    const { data, error } = await supabase.storage
      .from('order-issue-photos')
      .createSignedUrl(photoPath, 3600);

    if (error) {
      log.error('OrderIssuesRepository.getPhotoSignedUrl error:', error.message);
      return null;
    }

    return data?.signedUrl || null;
  }
}
