import { supabase } from '../lib/supabase';

export type SupportCaseQueue = 'ALL' | 'UNASSIGNED' | 'MINE' | 'BREACHING' | 'WAITING' | 'MODERATION';
export type SupportCaseSource =
  | 'ORDER_ISSUE'
  | 'SUPPORT_REQUEST'
  | 'DATA_REPORT'
  | 'REVIEW_REPORT'
  | 'CASH_INCIDENT'
  | 'DISPUTE'
  | 'RESTAURANT_HELP';
export type SupportCasePriority = 'P1' | 'P2' | 'P3' | 'P4';
export type SupportCaseStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_CUSTOMER'
  | 'WAITING_RESTAURANT'
  | 'RESOLVED'
  | 'CLOSED';
export type SupportMessageAudience = 'CUSTOMER' | 'RESTAURANT' | 'STAFF';

export interface SupportCaseSummary {
  id: string;
  case_number: string;
  source: SupportCaseSource;
  source_id: string | null;
  requester_type: 'CUSTOMER' | 'RESTAURANT';
  requester_name: string | null;
  requester_phone_masked: string | null;
  order_id: string | null;
  order_number: string | null;
  restaurant_id: string | null;
  restaurant_name: string | null;
  category: string;
  subject: string;
  priority: SupportCasePriority;
  status: SupportCaseStatus;
  assigned_to: string | null;
  assignee_name: string | null;
  first_response_due_at: string;
  resolution_due_at: string;
  first_responded_at: string | null;
  resolved_at: string | null;
  sla_paused_at: string | null;
  is_backfilled: boolean;
  is_breaching: boolean;
  created_at: string;
  csat_rating?: number | null;
  csat_comment?: string | null;
  csat_submitted_at?: string | null;
}

export interface SupportCaseMessage {
  id: string;
  author_type: 'CUSTOMER' | 'RESTAURANT' | 'STAFF' | 'SYSTEM';
  author_user_id: string | null;
  author_name: string | null;
  audience: SupportMessageAudience;
  body: string;
  attachment_paths: string[];
  created_at: string;
}

export interface SupportSavedReply {
  id: string;
  slug: string;
  title_en: string;
  title_sw: string;
  body_en: string;
  body_sw: string;
  is_active: boolean;
}

export interface HelpArticle {
  id: string;
  slug: string;
  topic: string;
  title_en: string;
  title_sw: string;
  body_en: string;
  body_sw: string;
  is_published: boolean;
  sort_order: number;
}

export interface Order360Payload {
  order: {
    id: string;
    order_number: string;
    status: string;
    payment_status: string;
    payment_method: string;
    dining_option: string;
    subtotal_tzs: number;
    delivery_fee_tzs: number;
    service_fee_tzs: number;
    total_tzs: number;
    created_at: string;
    promised_at: string | null;
  };
  restaurant: { id: string; name: string } | null;
  items: Array<{ name: string; quantity: number; total_price_tzs: number }>;
  payments: Array<{ id: string; amount_tzs: number; status: string; provider: string; merchant_reference: string; created_at: string }>;
  refunds: Array<{ id: string; requested_amount_tzs: number; status: string; created_at: string }>;
}

export interface SupportCaseDetailPayload {
  case: SupportCaseSummary;
  order_360: Order360Payload | null;
  messages: SupportCaseMessage[];
  previous_cases: Array<{ id: string; case_number: string; source: SupportCaseSource; subject: string; status: SupportCaseStatus; priority: SupportCasePriority; created_at: string }>;
  saved_replies: SupportSavedReply[];
}

export interface SupportInboxResponse {
  cases: SupportCaseSummary[];
  counts: {
    unassigned: number;
    mine: number;
    breaching: number;
    waiting: number;
    moderation: number;
  };
}

export const SupportInboxRepository = {
  async getAdminInbox(params: {
    queue?: SupportCaseQueue;
    source?: SupportCaseSource | null;
    priority?: SupportCasePriority | null;
    status?: SupportCaseStatus | null;
    search?: string | null;
    limit?: number;
    offset?: number;
  }): Promise<SupportInboxResponse> {
    const { data, error } = await supabase.rpc('get_admin_support_inbox', {
      p_queue: params.queue || 'ALL',
      p_source: params.source || null,
      p_priority: params.priority || null,
      p_status: params.status || null,
      p_search: params.search || null,
      p_limit: params.limit ?? 50,
      p_offset: params.offset ?? 0,
    });
    if (error) throw new Error(error.message);
    return (data || { cases: [], counts: { unassigned: 0, mine: 0, breaching: 0, waiting: 0, moderation: 0 } }) as SupportInboxResponse;
  },

  async getAdminCaseDetail(caseId: string): Promise<SupportCaseDetailPayload> {
    const { data, error } = await supabase.rpc('get_admin_support_case_detail', {
      p_case_id: caseId,
    });
    if (error) throw new Error(error.message);
    return data as SupportCaseDetailPayload;
  },

  async assignCase(caseId: string, assigneeId: string | null): Promise<void> {
    const { error } = await supabase.rpc('assign_support_case_secure', {
      p_case_id: caseId,
      p_assignee_id: assigneeId,
    });
    if (error) throw new Error(error.message);
  },

  async updateStatus(caseId: string, status: SupportCaseStatus): Promise<void> {
    const { error } = await supabase.rpc('update_support_case_status_secure', {
      p_case_id: caseId,
      p_status: status,
    });
    if (error) throw new Error(error.message);
  },

  async replyAsStaff(params: {
    caseId: string;
    audience: SupportMessageAudience;
    body: string;
    attachmentPaths?: string[];
    nextStatus?: SupportCaseStatus | null;
  }): Promise<void> {
    const { error } = await supabase.rpc('reply_support_case_secure', {
      p_case_id: params.caseId,
      p_audience: params.audience,
      p_body: params.body,
      p_attachment_paths: params.attachmentPaths || [],
      p_next_status: params.nextStatus || null,
    });
    if (error) throw new Error(error.message);
  },

  async revealCasePii(caseId: string, reason: string): Promise<{ phone: string | null; full_name: string | null }> {
    const { data, error } = await supabase.rpc('reveal_support_case_pii_secure', {
      p_case_id: caseId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return (data || { phone: null, full_name: null }) as { phone: string | null; full_name: string | null };
  },

  async requestRefundFromCase(params: {
    paymentId: string;
    amountTzs: number;
    reasonCode: string;
    reasonDetail: string;
    idempotencyKey: string;
    adminUserId: string;
  }): Promise<void> {
    const { error } = await supabase.rpc('request_refund_admin_secure', {
      p_payment_id: params.paymentId,
      p_requested_amount_tzs: params.amountTzs,
      p_reason_code: params.reasonCode,
      p_reason_detail: params.reasonDetail,
      p_idempotency_key: params.idempotencyKey,
      p_admin_user_id: params.adminUserId,
    });
    if (error) throw new Error(error.message);
  },

  async nudgeRestaurantFromCase(orderId: string): Promise<void> {
    const { error } = await supabase.rpc('admin_nudge_restaurant_for_order_secure', {
      p_order_id: orderId,
    });
    if (error) throw new Error(error.message);
  },

  async cancelOrderFromCase(orderId: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('admin_cancel_order_secure', {
      p_order_id: orderId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
  },

  async searchHelpArticles(query = '', topic: string | null = null): Promise<HelpArticle[]> {
    const { data, error } = await supabase.rpc('search_help_articles', {
      p_query: query,
      p_topic: topic,
    });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? (data as HelpArticle[]) : [];
  },

  async upsertHelpArticle(article: Partial<HelpArticle> & { slug: string; topic: string; title_en: string; title_sw: string; body_en: string; body_sw: string }): Promise<string> {
    const { data, error } = await supabase.rpc('upsert_help_article_secure', {
      p_id: article.id || null,
      p_slug: article.slug,
      p_topic: article.topic,
      p_title_en: article.title_en,
      p_title_sw: article.title_sw,
      p_body_en: article.body_en,
      p_body_sw: article.body_sw,
      p_is_published: article.is_published ?? true,
    });
    if (error) throw new Error(error.message);
    return String(data);
  },

  async upsertSavedReply(reply: { id?: string | null; slug: string; title_en: string; title_sw: string; body_en: string; body_sw: string }): Promise<string> {
    const { data, error } = await supabase.rpc('upsert_support_saved_reply_secure', {
      p_id: reply.id || null,
      p_slug: reply.slug,
      p_title_en: reply.title_en,
      p_title_sw: reply.title_sw,
      p_body_en: reply.body_en,
      p_body_sw: reply.body_sw,
    });
    if (error) throw new Error(error.message);
    return String(data);
  },

  async createCase(params: {
    source: 'SUPPORT_REQUEST' | 'RESTAURANT_HELP';
    category: string;
    subject: string;
    body: string;
    orderId?: string | null;
    restaurantId?: string | null;
    attachmentPaths?: string[];
  }): Promise<{ case_id: string; case_number: string }> {
    const { data, error } = await supabase.rpc('create_support_case_secure', {
      p_source: params.source,
      p_category: params.category,
      p_subject: params.subject,
      p_body: params.body,
      p_order_id: params.orderId || null,
      p_restaurant_id: params.restaurantId || null,
      p_attachment_paths: params.attachmentPaths || [],
    });
    if (error) throw new Error(error.message);
    return data as { case_id: string; case_number: string };
  },

  async listMyCases(restaurantId: string | null = null): Promise<SupportCaseSummary[]> {
    const { data, error } = await supabase.rpc('list_my_support_cases', {
      p_restaurant_id: restaurantId,
      p_limit: 30,
    });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? (data as SupportCaseSummary[]) : [];
  },

  async getMyCaseDetail(caseId: string): Promise<{ case: SupportCaseSummary; messages: SupportCaseMessage[] }> {
    const { data, error } = await supabase.rpc('get_my_support_case_detail', {
      p_case_id: caseId,
    });
    if (error) throw new Error(error.message);
    return data as { case: SupportCaseSummary; messages: SupportCaseMessage[] };
  },

  async postRequesterReply(caseId: string, body: string, attachmentPaths: string[] = []): Promise<void> {
    const { error } = await supabase.rpc('post_support_case_reply_secure', {
      p_case_id: caseId,
      p_body: body,
      p_attachment_paths: attachmentPaths,
    });
    if (error) throw new Error(error.message);
  },

  async submitCsat(caseId: string, rating: number, comment?: string): Promise<void> {
    const { error } = await supabase.rpc('submit_support_case_csat_secure', {
      p_case_id: caseId,
      p_rating: rating,
      p_comment: comment?.trim() || null,
    });
    if (error) throw new Error(error.message);
  },

  async uploadAttachment(caseId: string, fileName: string, blob: Blob, contentType: string): Promise<string> {
    const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowed.includes(contentType)) {
      throw new Error('400 INVALID_ATTACHMENT_TYPE: Only JPG, PNG, or PDF files are allowed.');
    }
    if (blob.size > 5 * 1024 * 1024) {
      throw new Error('400 ATTACHMENT_TOO_LARGE: Attachment must be 5 MB or smaller.');
    }
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${caseId}/${Date.now()}_${safeName}`;
    const { error } = await supabase.storage
      .from('support-attachments')
      .upload(path, blob, { contentType, upsert: false });
    if (error) throw new Error(error.message);
    return path;
  },

  async getAttachmentSignedUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
      .from('support-attachments')
      .createSignedUrl(path, 300);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  },
};
