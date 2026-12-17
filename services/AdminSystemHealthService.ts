import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { PlatformSwitchesRepository } from '../repositories/platformSwitches.repository';
import { SystemHealthTelemetry } from '../types/platformSwitches';

export type SubsystemStatus = 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNVERIFIED';

export interface PlatformHealthStatus {
  status: SubsystemStatus;
  latencyMs?: number;
  message?: string;
  checkedAt?: string;
}

export interface SubsystemHealth {
  name: string;
  category: string;
  status: SubsystemStatus;
  latencyMs?: number;
  message: string;
  checkedAt: string;
  details?: Record<string, any>;
}

export interface PlatformHealthReport {
  overallStatus: SubsystemStatus;
  checkedAt: string;
  checks: SubsystemHealth[];
  telemetry?: SystemHealthTelemetry | null;
  edgeFunctionErrorsLastHour?: number;
}

export class AdminSystemHealthService {
  public static async getHealth(): Promise<PlatformHealthStatus> {
    const report = await this.checkHealth();
    const dbCheck = report.checks.find((c) => c.name.toLowerCase().includes('database'));
    return {
      status: report.overallStatus,
      latencyMs: dbCheck?.latencyMs,
      message: `${report.checks.filter((c) => c.status === 'HEALTHY').length}/${report.checks.length} Subsystems Healthy`,
      checkedAt: report.checkedAt,
    };
  }

  public static async checkHealth(): Promise<PlatformHealthReport> {
    const now = new Date().toISOString();

    if (!isSupabaseConfigured()) {
      return {
        overallStatus: 'UNVERIFIED',
        checkedAt: now,
        checks: [
          {
            name: 'PostgreSQL Database',
            category: 'Core Data Engine',
            status: 'UNVERIFIED',
            message: 'Supabase client is not configured; offline development mode active.',
            checkedAt: now,
          },
        ],
        telemetry: null,
        edgeFunctionErrorsLastHour: 0,
      };
    }

    const telemetryPromise = PlatformSwitchesRepository.getSystemHealthTelemetry().catch(() => null);

    try {
      const { data, error } = await supabase.functions.invoke('admin-system-health');
      if (!error && data && Array.isArray(data.checks)) {
        const telemetry = await telemetryPromise;
        const overallStatus: SubsystemStatus =
          telemetry?.hasCronRed && data.overallStatus !== 'DOWN'
            ? 'DOWN'
            : (data.overallStatus as SubsystemStatus);
        return {
          overallStatus,
          checkedAt: data.checkedAt || now,
          checks: data.checks,
          telemetry: telemetry
            ? { ...telemetry, notificationHealth: data.notificationHealth ?? null }
            : null,
          edgeFunctionErrorsLastHour: Number(data.edgeFunctionErrorsLastHour || 0),
        };
      }
    } catch {
      // Fall back to direct RPC + DB probe
    }

    const start = performance.now();
    let dbStatus: SubsystemStatus = 'HEALTHY';
    let latency = 0;
    let msg = 'PostgreSQL reachable via direct client probe.';

    try {
      const { error } = await supabase.from('platform_financial_settings').select('id').limit(1);
      latency = Math.round(performance.now() - start);
      if (error) {
        dbStatus = 'DEGRADED';
        msg = `Database query returned: ${error.message}`;
      }
    } catch (e: any) {
      dbStatus = 'DOWN';
      msg = e?.message || 'Database unreachable';
    }

    const telemetry = await telemetryPromise;
    const sw = await PlatformSwitchesRepository.getPublicSwitches(true).catch(() => null);
    const missingSupport: string[] = [];
    if (sw) {
      if (!sw.supportContact.phone.trim()) missingSupport.push('phone');
      if (!sw.supportContact.whatsapp.trim()) missingSupport.push('whatsapp');
      if (!sw.supportContact.email.trim()) missingSupport.push('email');
    }
    const fallbackChecks: SubsystemHealth[] = [
      {
        name: 'PostgreSQL Database',
        category: 'Core Data Engine',
        status: dbStatus,
        latencyMs: latency,
        message: msg,
        checkedAt: now,
      },
      {
        name: 'Scheduled Cron Jobs',
        category: 'Background Schedulers',
        status: telemetry ? (telemetry.hasCronRed ? 'DOWN' : 'HEALTHY') : 'UNVERIFIED',
        message: telemetry
          ? telemetry.hasCronRed
            ? 'One or more cron jobs missed >= 2 runs.'
            : 'All cron schedules within expected run windows.'
          : 'Cron telemetry unverified.',
        checkedAt: now,
      },
      {
        name: 'Support Contacts Configured',
        category: 'Customer & Merchant Support',
        status: !sw ? 'UNVERIFIED' : missingSupport.length > 0 ? 'DEGRADED' : 'HEALTHY',
        message: !sw
          ? 'Support contact settings unverified.'
          : missingSupport.length > 0
            ? `Support contact(s) empty (${missingSupport.join(', ')}); showing in-app help only.`
            : 'Support phone, WhatsApp, and email configured.',
        checkedAt: now,
      },
      {
        name: 'Edge Function Health Probe',
        category: 'Serverless Runtime',
        status: 'DEGRADED',
        message: 'admin-system-health edge function unreachable; showing direct DB telemetry.',
        checkedAt: now,
      },
    ];

    const overallStatus: SubsystemStatus = fallbackChecks.some((c) => c.status === 'DOWN')
      ? 'DOWN'
      : fallbackChecks.some((c) => c.status === 'DEGRADED')
      ? 'DEGRADED'
      : 'UNVERIFIED';

    return {
      overallStatus,
      checkedAt: now,
      checks: fallbackChecks,
      telemetry,
      edgeFunctionErrorsLastHour: 0,
    };
  }
}
