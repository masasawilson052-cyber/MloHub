import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PaymentGatewayFactory } from '../_shared/payments/PaymentGatewayFactory.ts';
import {
  compareSettlementReport,
  InternalPaymentRecord,
  ProviderSettlementItem,
} from '../_shared/payments/dailyReconciliation.ts';

const jsonHeaders = { 'Content-Type': 'application/json' };

// ─── Types ────────────────────────────────────────────────────────────────────

interface StalePayment {
  id: string;
  order_id: string;
  amount_tzs: number;
  provider: string;
  provider_reference: string | null;
  merchant_reference: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ReconcileResult {
  paymentId: string;
  outcome: 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'SKIPPED' | 'ERROR';
  reason?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Payments older than this (seconds) are eligible for automated batch reconciliation. */
const STALE_THRESHOLD_SECONDS = 30;

/** Payments older than this (minutes) with no gateway reference are auto-failed. */
const ORPHAN_TIMEOUT_MINUTES = 15;

/** Maximum payments processed in a single batch reconciliation run. */
const BATCH_LIMIT = 50;

// ─── Auth helpers ─────────────────────────────────────────────────────────────

async function authorizeRequest(
  req: Request,
  supabaseUrl: string,
  anonKey: string,
  serviceRoleKey: string
): Promise<{
  mode: 'WORKER' | 'ADMIN';
  actorId?: string;
} | null> {
  const auth = req.headers.get('Authorization') || '';

  // 1. Service-role Bearer (cron / worker)
  if (auth === `Bearer ${serviceRoleKey}`) {
    return { mode: 'WORKER' };
  }

  // 2. Explicit worker secret header
  const workerSecret = Deno.env.get('RECONCILE_WORKER_SECRET');
  if (workerSecret) {
    const xWorker = req.headers.get('x-worker-secret') || req.headers.get('x-reconciliation-secret');
    if (xWorker === workerSecret) {
      return { mode: 'WORKER' };
    }
  }

  // 3. User JWT: check for Admin + AAL2
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7);
    if (!token) return null;

    try {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: auth } },
      });

      const {
        data: { user },
        error: userErr,
      } = await userClient.auth.getUser(token);
      if (userErr || !user) return null;

      // Check AAL2
      const { error: aal2Err } = await userClient.rpc('require_admin_aal2');
      if (aal2Err) {
        console.warn('[reconcile-payments] require_admin_aal2 check failed:', aal2Err.message);
        return null;
      }

      // Check admin
      const { data: isAdmin, error: adminErr } = await userClient.rpc('is_admin', {
        p_user_id: user.id,
      });
      if (adminErr || !isAdmin) {
        console.warn('[reconcile-payments] is_admin check failed:', adminErr?.message);
        return null;
      }

      return { mode: 'ADMIN', actorId: user.id };
    } catch (e: any) {
      console.warn('[reconcile-payments] Admin auth verification exception:', e.message);
      return null;
    }
  }

  return null;
}

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(withObserve('reconcile-payments', async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ success: false, error: 'METHOD_NOT_ALLOWED' }),
      { status: 405, headers: jsonHeaders }
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('EXPO_PUBLIC_SUPABASE_ANON_KEY') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ success: false, error: 'SERVER_CONFIGURATION_ERROR' }),
      { status: 500, headers: jsonHeaders }
    );
  }

  // Dual Authorization: Service-role / Worker secret OR Authenticated Admin + AAL2
  const authResult = await authorizeRequest(req, supabaseUrl, anonKey, serviceRoleKey);
  if (!authResult) {
    return new Response(
      JSON.stringify({ success: false, error: 'UNAUTHORIZED', message: 'Valid worker secret or Admin AAL2 session required.' }),
      { status: 401, headers: jsonHeaders }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();
  const orphanThreshold = new Date(now.getTime() - ORPHAN_TIMEOUT_MINUTES * 60 * 1000).toISOString();

  let body: {
    paymentId?: string;
    mode?: string;
    daily?: boolean;
    date?: string;
    provider?: string;
    providerReport?: ProviderSettlementItem[];
  } = {};
  try {
    body = await req.json();
  } catch {
    // optional body
  }

  try {
    // --------------------------------------------------------------------------
    // DAILY SETTLEMENT REPORT MATCHING
    // --------------------------------------------------------------------------
    if (body.mode === 'DAILY_SETTLEMENT' || body.daily === true) {
      const targetDate = body.date || new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const periodStart = `${targetDate}T00:00:00+03:00`;
      const periodEnd = `${targetDate}T23:59:59.999+03:00`;
      const providerName = (body.provider || Deno.env.get('PAYMENT_PROVIDER') || 'selcom').toUpperCase();

      let providerReport: ProviderSettlementItem[] = Array.isArray(body.providerReport) ? body.providerReport : [];
      if (providerReport.length === 0) {
        const reportUrl = Deno.env.get('SELCOM_SETTLEMENT_REPORT_URL') || Deno.env.get('PAYMENT_SETTLEMENT_REPORT_URL');
        if (reportUrl) {
          const resp = await fetch(`${reportUrl}?date=${encodeURIComponent(targetDate)}`, {
            headers: { Authorization: `Bearer ${Deno.env.get('SELCOM_API_KEY') || ''}` },
          });
          if (resp.ok) {
            const payload = await resp.json().catch(() => ({}));
            if (Array.isArray(payload?.items)) providerReport = payload.items;
          }
        }
      }

      const { data: dayPayments, error: dayErr } = await adminClient
        .from('payments')
        .select('id, provider_reference, merchant_reference, amount_tzs, status')
        .eq('status', 'SUCCESS')
        .gte('paid_at', periodStart)
        .lte('paid_at', periodEnd);

      if (dayErr) {
        return new Response(
          JSON.stringify({ success: false, error: 'FETCH_FAILED', message: dayErr.message }),
          { status: 500, headers: jsonHeaders }
        );
      }

      const summary = compareSettlementReport(
        (dayPayments || []) as InternalPaymentRecord[],
        providerReport
      );

      const { data: runRow, error: runErr } = await adminClient
        .from('reconciliation_runs')
        .insert({
          provider: providerName,
          run_date: targetDate,
          period_start: periodStart,
          period_end: periodEnd,
          status: summary.hasMismatch ? 'MISMATCH' : 'MATCHED',
          matched: summary.matched,
          missing_ours: summary.missingOurs,
          missing_theirs: summary.missingTheirs,
          amount_diff_tzs: summary.amountDiffTzs,
          completed_at: new Date().toISOString(),
          created_by: authResult.actorId || null,
          summary: {
            matched: summary.matched,
            missing_ours: summary.missingOurs,
            missing_theirs: summary.missingTheirs,
            amount_diff_tzs: summary.amountDiffTzs,
            mismatches: summary.mismatches.slice(0, 50),
          },
        })
        .select('id')
        .single();

      if (runErr) {
        return new Response(
          JSON.stringify({ success: false, error: 'RECON_RUN_INSERT_FAILED', message: runErr.message }),
          { status: 500, headers: jsonHeaders }
        );
      }

      if (summary.hasMismatch) {
        await adminClient.rpc('emit_reconciliation_mismatch_alert_secure', {
          p_run_id: runRow.id,
          p_provider: providerName,
          p_run_date: targetDate,
          p_missing_ours: summary.missingOurs,
          p_missing_theirs: summary.missingTheirs,
          p_amount_diff_tzs: summary.amountDiffTzs,
        });
      }

      return new Response(
        JSON.stringify({
          success: true,
          runId: runRow.id,
          runDate: targetDate,
          provider: providerName,
          matched: summary.matched,
          missing_ours: summary.missingOurs,
          missing_theirs: summary.missingTheirs,
          amount_diff_tzs: summary.amountDiffTzs,
          alertRaised: summary.hasMismatch,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // --------------------------------------------------------------------------
    // SINGLE PAYMENT RECONCILIATION (Explicit Admin Request)
    // --------------------------------------------------------------------------
    if (body.paymentId) {
      const { data: payment, error: fetchErr } = await adminClient
        .from('payments')
        .select('id, order_id, amount_tzs, provider, provider_reference, merchant_reference, status, created_at, updated_at')
        .eq('id', body.paymentId)
        .is('duplicate_of_payment_id', null)
        .maybeSingle();

      if (fetchErr || !payment) {
        return new Response(
          JSON.stringify({ success: false, error: 'PAYMENT_NOT_FOUND', message: 'Payment record not found.' }),
          { status: 404, headers: jsonHeaders }
        );
      }

      if (payment.status !== 'PENDING') {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'PAYMENT_NOT_PENDING',
            message: `Only PENDING payments can be reconciled (current status: ${payment.status}).`,
          }),
          { status: 400, headers: jsonHeaders }
        );
      }

      const result = await reconcilePayment(adminClient, payment as StalePayment, orphanThreshold);

      // Audit log for manual Admin reconciliation
      if (authResult.mode === 'ADMIN' && authResult.actorId) {
        try {
          await adminClient.from('audit_logs').insert({
            admin_user_id: authResult.actorId,
            action: 'ADMIN_RECONCILE_PAYMENT',
            target_type: 'PAYMENT',
            target_id: payment.id,
            details: {
              outcome: result.outcome,
              reason: result.reason || null,
            },
            created_at: new Date().toISOString(),
          });
        } catch (auditErr: any) {
          console.warn('[reconcile-payments] Audit log insert error:', auditErr.message);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          processed: 1,
          results: [result],
          outcome: result.outcome,
          reason: result.reason,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // --------------------------------------------------------------------------
    // BATCH RECONCILIATION (Cron / Worker Flow)
    // --------------------------------------------------------------------------
    const staleThreshold = new Date(now.getTime() - STALE_THRESHOLD_SECONDS * 1000).toISOString();

    const { data: stalePayments, error: fetchErr } = await adminClient
      .from('payments')
      .select('id, order_id, amount_tzs, provider, provider_reference, merchant_reference, status, created_at, updated_at')
      .eq('status', 'PENDING')
      .is('duplicate_of_payment_id', null)
      .lt('updated_at', staleThreshold)
      .order('updated_at', { ascending: true })
      .limit(BATCH_LIMIT);

    if (fetchErr) {
      console.error('[reconcile-payments] Failed to fetch stale payments:', fetchErr);
      return new Response(
        JSON.stringify({ success: false, error: 'FETCH_FAILED', message: fetchErr.message }),
        { status: 500, headers: jsonHeaders }
      );
    }

    if (!stalePayments || stalePayments.length === 0) {
      try {
        await adminClient.from('system_worker_heartbeats').upsert({
          worker_name: 'reconcile-payments',
          last_heartbeat: new Date().toISOString(),
          status: 'HEALTHY',
          details: { processed: 0, confirmed: 0, failed: 0, skipped: 0, errors: 0 },
          error_count_last_hour: 0,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // best-effort heartbeat
      }

      return new Response(
        JSON.stringify({ success: true, processed: 0, results: [] }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const results: ReconcileResult[] = [];

    for (const payment of stalePayments as StalePayment[]) {
      const result = await reconcilePayment(adminClient, payment, orphanThreshold);
      results.push(result);
    }

    const confirmed = results.filter((r) => r.outcome === 'CONFIRMED').length;
    const failed = results.filter((r) => r.outcome === 'FAILED' || r.outcome === 'CANCELLED').length;
    const skipped = results.filter((r) => r.outcome === 'SKIPPED').length;
    const errors = results.filter((r) => r.outcome === 'ERROR').length;

    console.log(`[reconcile-payments] Run complete — confirmed: ${confirmed}, failed: ${failed}, skipped: ${skipped}, errors: ${errors}`);

    try {
      await adminClient.from('system_worker_heartbeats').upsert({
        worker_name: 'reconcile-payments',
        last_heartbeat: new Date().toISOString(),
        status: errors > 0 ? 'DEGRADED' : 'HEALTHY',
        details: { processed: stalePayments.length, confirmed, failed, skipped, errors },
        error_count_last_hour: errors,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // best-effort heartbeat
    }

    return new Response(
      JSON.stringify({
        success: true,
        processed: stalePayments.length,
        confirmed,
        failed,
        skipped,
        errors,
        results,
      }),
      { status: 200, headers: jsonHeaders }
    );
  } catch (err: any) {
    console.error('[reconcile-payments] Unexpected error:', err);
    return new Response(
      JSON.stringify({ success: false, error: 'RECONCILE_ERROR', message: err?.message || 'Unexpected error' }),
      { status: 500, headers: jsonHeaders }
    );
  }
}));

// ─── Per-payment reconciliation logic ─────────────────────────────────────────

// deno-lint-ignore no-explicit-any
type AdminClient = ReturnType<typeof createClient<any>>;

async function reconcilePayment(
  adminClient: AdminClient,
  payment: StalePayment,
  orphanThreshold: string
): Promise<ReconcileResult> {
  try {
    // Orphan: no gateway reference and past the orphan timeout → auto-fail
    if (!payment.provider_reference && !payment.merchant_reference) {
      if (payment.created_at < orphanThreshold) {
        await adminClient
          .from('payments')
          .update({
            status: 'FAILED',
            updated_at: new Date().toISOString(),
          })
          .eq('id', payment.id);

        console.warn(`[reconcile-payments] Orphan auto-failed: ${payment.id}`);
        return { paymentId: payment.id, outcome: 'FAILED', reason: 'ORPHAN_TIMEOUT' };
      }

      // Too recent to decide — skip
      return { paymentId: payment.id, outcome: 'SKIPPED', reason: 'NO_REFERENCE_YET' };
    }

    // Build gateway and query live status
    const gateway = PaymentGatewayFactory.getGateway();
    const statusResponse = await gateway.queryStatus(
      payment.provider_reference || '',
      payment.merchant_reference || ''
    );

    if (!statusResponse || !statusResponse.status) {
      return { paymentId: payment.id, outcome: 'SKIPPED', reason: 'GATEWAY_NO_STATUS' };
    }

    const gatewayStatus = statusResponse.status.toUpperCase();

    if (gatewayStatus === 'PAID' || gatewayStatus === 'COMPLETED' || gatewayStatus === 'SUCCESS') {
      // Validate amount match (allow ±1 TZS rounding tolerance)
      const gatewayAmount = Number((statusResponse as { amount?: number }).amount ?? 0);
      if (gatewayAmount > 0 && Math.abs(gatewayAmount - payment.amount_tzs) > 1) {
        console.error(`[reconcile-payments] Amount mismatch for ${payment.id}: expected ${payment.amount_tzs}, got ${gatewayAmount}`);
        await adminClient
          .from('payments')
          .update({
            status: 'FAILED',
            updated_at: new Date().toISOString(),
          })
          .eq('id', payment.id);
        return { paymentId: payment.id, outcome: 'FAILED', reason: 'AMOUNT_MISMATCH' };
      }

      // Confirm via canonical RPC (same path as live webhook)
      const { data: rpcData, error: rpcErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
        p_merchant_reference: payment.merchant_reference,
        p_gateway_reference: payment.provider_reference,
        p_provider: String(payment.provider || 'selcom').toLowerCase(),
        p_collected_amount: payment.amount_tzs,
        p_event_id: `reconcile_${payment.id}_${Date.now()}`,
        p_raw_payload: { reconciled: true, gateway_status: gatewayStatus },
      });

      if (rpcErr || rpcData?.success === false) {
        console.error(`[reconcile-payments] RPC confirm failed for ${payment.id}:`, rpcErr || rpcData?.error);
        return { paymentId: payment.id, outcome: 'ERROR', reason: rpcErr?.message || rpcData?.error };
      }

      if (rpcData?.duplicate) {
        return { paymentId: payment.id, outcome: 'CONFIRMED', reason: 'DUPLICATE_PAYMENT' };
      }

      return { paymentId: payment.id, outcome: 'CONFIRMED' };
    } else if (
      gatewayStatus === 'FAILED' ||
      gatewayStatus === 'CANCELLED' ||
      gatewayStatus === 'REJECTED' ||
      gatewayStatus === 'EXPIRED'
    ) {
      await adminClient
        .from('payments')
        .update({
          status: gatewayStatus === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
          updated_at: new Date().toISOString(),
        })
        .eq('id', payment.id);

      return {
        paymentId: payment.id,
        outcome: gatewayStatus === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
        reason: `GATEWAY_${gatewayStatus}`,
      };
    } else {
      // Still PENDING at gateway — leave it alone
      return { paymentId: payment.id, outcome: 'SKIPPED', reason: `GATEWAY_STILL_${gatewayStatus}` };
    }
  } catch (err: any) {
    console.error(`[reconcile-payments] Error processing ${payment.id}:`, err);
    return { paymentId: payment.id, outcome: 'ERROR', reason: err?.message || 'Unknown error' };
  }
}
