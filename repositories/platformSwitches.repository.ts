import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  PlatformIncident,
  PlatformSwitchKey,
  PublicPlatformSwitches,
  SystemHealthTelemetry,
} from '../types/platformSwitches';

const CACHE_TTL_MS = 25_000; // <= 30s effective window for switches

let cachedSwitches: { value: PublicPlatformSwitches; fetchedAt: number } | null = null;

const DEFAULT_SWITCHES: PublicPlatformSwitches = {
  maintenanceMode: false,
  ordersPaused: false,
  pausedZones: [],
  disabledPaymentMethods: [],
  restaurantApplicationsEnabled: true,
  phoneLoginEnabled: false,
  customerBanner: { enabled: false, textEn: '', textSw: '', endsAt: null },
  supportContact: { phone: '', whatsapp: '', email: '', hours: '' },
  updatedAt: new Date(0).toISOString(),
};

function mapSwitches(raw: any): PublicPlatformSwitches {
  if (!raw || typeof raw !== 'object') return DEFAULT_SWITCHES;
  const banner = raw.customer_banner || {};
  const support = raw.support_contact || {};
  return {
    maintenanceMode: Boolean(raw.maintenance_mode),
    ordersPaused: Boolean(raw.orders_paused),
    pausedZones: Array.isArray(raw.paused_zones) ? raw.paused_zones.map(String) : [],
    disabledPaymentMethods: Array.isArray(raw.disabled_payment_methods)
      ? raw.disabled_payment_methods.map((m: any) => String(m).toUpperCase())
      : [],
    restaurantApplicationsEnabled: raw.restaurant_applications_enabled !== false,
    phoneLoginEnabled: Boolean(raw.phone_login_enabled),
    customerBanner: {
      enabled: Boolean(banner.enabled),
      textEn: String(banner.text_en || ''),
      textSw: String(banner.text_sw || ''),
      endsAt: banner.ends_at ? String(banner.ends_at) : null,
    },
    supportContact: {
      phone: String(support.phone || '').trim(),
      whatsapp: String(support.whatsapp || '').trim(),
      email: String(support.email || '').trim(),
      hours: String(support.hours || '').trim(),
    },
    updatedAt: String(raw.updated_at || new Date().toISOString()),
  };
}

function mapIncident(row: any): PlatformIncident {
  return {
    id: String(row.id),
    switchKey: String(row.switch_key || ''),
    scopeValue: row.scope_value ? String(row.scope_value) : null,
    status: row.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
    openedBy: row.opened_by || null,
    openedByName: String(row.opened_by_name || 'Admin'),
    openedAt: String(row.opened_at || ''),
    openReason: String(row.open_reason || ''),
    closedBy: row.closed_by || null,
    closedByName: row.closed_by_name || null,
    closedAt: row.closed_at || null,
    closeNote: row.close_note || null,
    metadata: row.metadata || {},
  };
}

export class PlatformSwitchesRepository {
  public static clearCache(): void {
    cachedSwitches = null;
  }

  public static async getPublicSwitches(forceRefresh = false): Promise<PublicPlatformSwitches> {
    if (!forceRefresh && cachedSwitches && Date.now() - cachedSwitches.fetchedAt < CACHE_TTL_MS) {
      return cachedSwitches.value;
    }
    if (!isSupabaseConfigured()) return DEFAULT_SWITCHES;
    try {
      const { data, error } = await supabase.rpc('get_public_platform_switches');
      if (error) throw error;
      const mapped = mapSwitches(data);
      cachedSwitches = { value: mapped, fetchedAt: Date.now() };
      return mapped;
    } catch {
      return cachedSwitches?.value || DEFAULT_SWITCHES;
    }
  }

  public static async setSwitch(
    switchKey: PlatformSwitchKey,
    enabled: boolean,
    reason: string,
    payload: Record<string, any> = {}
  ): Promise<{
    success: boolean;
    incidentId?: string | null;
    incidentStatus?: string | null;
    switches?: PublicPlatformSwitches;
    error?: string;
  }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Database not configured.' };
    }
    try {
      const { data, error } = await supabase.rpc('set_platform_switch_secure', {
        p_switch_key: switchKey,
        p_enabled: enabled,
        p_reason: reason.trim(),
        p_payload: payload,
      });
      if (error) return { success: false, error: error.message };
      cachedSwitches = null;
      const switches = data?.switches ? mapSwitches(data.switches) : undefined;
      if (switches) cachedSwitches = { value: switches, fetchedAt: Date.now() };
      return {
        success: true,
        incidentId: data?.incident_id || null,
        incidentStatus: data?.incident_status || null,
        switches,
      };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Switch update failed.' };
    }
  }

  public static async listIncidents(
    status: 'ALL' | 'OPEN' | 'CLOSED' = 'ALL',
    limit = 50
  ): Promise<PlatformIncident[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.rpc('get_admin_incidents', {
      p_status: status,
      p_limit: limit,
    });
    if (error) throw error;
    const arr = Array.isArray(data?.incidents) ? data.incidents : [];
    return arr.map(mapIncident);
  }

  public static async getSystemHealthTelemetry(): Promise<SystemHealthTelemetry | null> {
    if (!isSupabaseConfigured()) return null;
    const { data, error } = await supabase.rpc('get_admin_system_health_telemetry');
    if (error || !data) return null;
    return {
      checkedAt: String(data.checked_at || new Date().toISOString()),
      hasCronRed: Boolean(data.has_cron_red),
      cronSummary: data.cron_summary
        ? {
            scheduled: Number(data.cron_summary.scheduled || 0),
            expected: Number(data.cron_summary.expected || 10),
            pgCronInstalled: Boolean(data.cron_summary.pg_cron_installed),
            pgNetInstalled: Boolean(data.cron_summary.pg_net_installed),
            vaultReady: Boolean(data.cron_summary.vault_ready),
            vault: {
              PROJECT_URL: Boolean(data.cron_summary.vault?.PROJECT_URL),
              NOTIFICATION_WORKER_SECRET: Boolean(data.cron_summary.vault?.NOTIFICATION_WORKER_SECRET),
            },
          }
        : undefined,
      outboxHttp: data.outbox_http
        ? {
            lastStatusCode:
              data.outbox_http.last_status_code === null || data.outbox_http.last_status_code === undefined
                ? null
                : Number(data.outbox_http.last_status_code),
            lastError: data.outbox_http.last_error ? String(data.outbox_http.last_error) : null,
            failures1h: Number(data.outbox_http.failures_1h || 0),
          }
        : undefined,
      crons: Array.isArray(data.crons)
        ? data.crons.map((c: any) => ({
            jobName: String(c.job_name),
            labelEn: String(c.label_en || c.job_name),
            labelSw: String(c.label_sw || c.job_name),
            scheduleUtc: c.schedule_utc ? String(c.schedule_utc) : undefined,
            eatTimeLabel: c.eat_time_label ? String(c.eat_time_label) : undefined,
            expectedIntervalMinutes: Number(c.expected_interval_minutes || 1),
            needsVault: Boolean(c.needs_vault),
            isScheduled: c.is_scheduled !== false,
            lastSuccessAt: c.last_success_at ? String(c.last_success_at) : null,
            missedRuns: Number(c.missed_runs || 0),
            status:
              c.status === 'NOT_SCHEDULED'
                ? 'NOT_SCHEDULED'
                : c.status === 'RED'
                ? 'RED'
                : c.status === 'AMBER'
                ? 'AMBER'
                : 'GREEN',
            lastError: c.last_error ? String(c.last_error) : null,
          }))
        : [],
      outbox: {
        pendingCount: Number(data.outbox?.pending_count || 0),
        processingCount: Number(data.outbox?.processing_count || 0),
        failedLastHour: Number(data.outbox?.failed_last_hour || 0),
        deadLetterCount: Number(data.outbox?.dead_letter_count || 0),
        smsFailuresLastHour: Number(data.outbox?.sms_failures_last_hour || 0),
      },
      payments30m: {
        totalAttempts: Number(data.payments_30m?.total_attempts || 0),
        failedCount: Number(data.payments_30m?.failed_count || 0),
        errorRatePct: Number(data.payments_30m?.error_rate_pct || 0),
        byMethod: Array.isArray(data.payments_30m?.by_method)
          ? data.payments_30m.by_method.map((m: any) => ({
              method: String(m.method),
              totalAttempts: Number(m.total_attempts || 0),
              failedCount: Number(m.failed_count || 0),
              errorRatePct: Number(m.error_rate_pct || 0),
            }))
          : [],
      },
      openIncidents: Array.isArray(data.open_incidents) ? data.open_incidents.map(mapIncident) : [],
      clientErrors24hTotal: Number(data.client_errors_24h_total || 0),
      topClientErrors24h: Array.isArray(data.top_client_errors_24h)
        ? data.top_client_errors_24h.map((e: any) => ({
            fingerprint: String(e.fingerprint || ''),
            message: String(e.message || ''),
            route: String(e.route || '/'),
            platform: String(e.platform || 'web'),
            occurrences: Number(e.occurrences || 0),
            affectedDevices: Number(e.affected_devices || 0),
            lastSeenAt: String(e.last_seen_at || ''),
          }))
        : [],
    };
  }

  public static async listDeliveryZones(): Promise<string[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase.rpc('get_delivery_zones_list');
      if (error || !Array.isArray(data)) return [];
      return data.map(String).filter((s) => s.trim().length >= 2);
    } catch {
      return [];
    }
  }

  public static async updateSupportContact(
    supportPhone: string,
    supportWhatsapp: string,
    reason: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Database not configured.' };
    }
    try {
      const { error } = await supabase.rpc('update_support_contact_secure', {
        p_support_phone: supportPhone.trim(),
        p_support_whatsapp: supportWhatsapp.trim(),
        p_reason: reason.trim(),
      });
      if (error) return { success: false, error: error.message };
      cachedSwitches = null;
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Failed to update support contact.' };
    }
  }

  public static async createSupportTicket(input: {
    subject: string;
    message: string;
    orderId?: string | null;
    contactInfo?: string | null;
  }): Promise<{ success: boolean; ticketId?: string; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Database not configured.' };
    }
    try {
      const { data, error } = await supabase.rpc('create_support_ticket_secure', {
        p_subject: input.subject.trim(),
        p_message: input.message.trim(),
        p_order_id: input.orderId || null,
        p_contact_info: input.contactInfo?.trim() || null,
      });
      if (error) return { success: false, error: error.message };
      const tid = data?.ticket_id || data?.id;
      return { success: true, ticketId: tid ? String(tid) : undefined };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Failed to send message.' };
    }
  }
}
