import { supabase } from '../lib/supabase';

export interface PaginatedResult<T> {
  rows: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface AuditLogPageRow {
  id: string;
  admin_user_id: string;
  admin_name: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface StaffNotificationPref {
  event_type: string;
  in_app_enabled: boolean;
  push_enabled: boolean;
}

export interface StaffAlertItem {
  id: string;
  type: string;
  title_en: string;
  title_sw: string;
  message_en: string;
  message_sw: string;
  is_read: boolean;
  data: Record<string, unknown> | null;
  created_at: string;
}

export async function fetchApplicationsPage(params: {
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<Record<string, unknown>>> {
  const { data, error } = await supabase.rpc('admin_list_applications_page', {
    p_status: params.status || null,
    p_search: params.search || null,
    p_page: params.page ?? 1,
    p_page_size: params.pageSize ?? 25,
  });
  if (error) throw error;
  return data as PaginatedResult<Record<string, unknown>>;
}

export async function fetchDataReportsPage(params: {
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<Record<string, unknown>>> {
  const { data, error } = await supabase.rpc('admin_list_data_reports_page', {
    p_status: params.status || null,
    p_search: params.search || null,
    p_page: params.page ?? 1,
    p_page_size: params.pageSize ?? 25,
  });
  if (error) throw error;
  return data as PaginatedResult<Record<string, unknown>>;
}

export async function fetchProfilesPage(params: {
  role?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<Record<string, unknown>>> {
  const { data, error } = await supabase.rpc('admin_list_profiles_page', {
    p_role: params.role || null,
    p_status: params.status || null,
    p_search: params.search || null,
    p_page: params.page ?? 1,
    p_page_size: params.pageSize ?? 25,
  });
  if (error) throw error;
  return data as PaginatedResult<Record<string, unknown>>;
}

export async function fetchAuditLogsPage(params: {
  adminUserId?: string;
  action?: string;
  targetType?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<AuditLogPageRow>> {
  const { data, error } = await supabase.rpc('admin_list_audit_logs_page', {
    p_admin_user_id: params.adminUserId || null,
    p_action: params.action || null,
    p_target_type: params.targetType || null,
    p_date_from: params.dateFrom || null,
    p_date_to: params.dateTo || null,
    p_search: params.search || null,
    p_page: params.page ?? 1,
    p_page_size: params.pageSize ?? 25,
  });
  if (error) throw error;
  return data as PaginatedResult<AuditLogPageRow>;
}

export async function logAuditCsvExport(filters: Record<string, unknown>) {
  const { data, error } = await supabase.rpc('log_audit_csv_export_secure', {
    p_filters: filters,
  });
  if (error) throw error;
  return data;
}

export async function fetchMyStaffNotificationPreferences(): Promise<StaffNotificationPref[]> {
  const { data, error } = await supabase.rpc('get_my_staff_notification_preferences');
  if (error) throw error;
  return (data as StaffNotificationPref[]) || [];
}

export async function updateMyStaffNotificationPreference(
  eventType: string,
  inAppEnabled: boolean,
  pushEnabled: boolean,
) {
  const { data, error } = await supabase.rpc('update_my_staff_notification_preference_secure', {
    p_event_type: eventType,
    p_in_app_enabled: inAppEnabled,
    p_push_enabled: pushEnabled,
  });
  if (error) throw error;
  return data;
}

export async function fetchAdminDailyDigest(date?: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('get_admin_daily_digest', {
    p_date: date || null,
  });
  if (error) throw error;
  return (data as Record<string, unknown>) || {};
}

export async function fetchStaffAlerts(userId: string, limit = 30): Promise<StaffAlertItem[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, title_en, title_sw, message_en, message_sw, is_read, data, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as StaffAlertItem[]) || [];
}

export async function markAllStaffAlertsRead(userId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) throw error;
}
