import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createFiscalReceiptProvider } from '../_shared/fiscal/FiscalReceiptProvider.ts';

const MAX_FISCAL_ATTEMPTS = 6;

Deno.serve(withObserve('process-fiscal-receipts', async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }), { status: 405 });
  }

  const workerSecret = Deno.env.get('NOTIFICATION_WORKER_SECRET');
  const provided = req.headers.get('x-worker-secret');
  if (!workerSecret || provided !== workerSecret) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const { data: cfg } = await adminClient
    .from('platform_financial_settings')
    .select('environment_name, fiscal_receipts_enabled, fiscal_receipt_provider')
    .limit(1)
    .maybeSingle();

  const envProvider = (Deno.env.get('FISCAL_PROVIDER') || '').trim();
  const resolvedProviderName = envProvider || String(cfg?.fiscal_receipt_provider || 'NONE');

  if (!cfg?.fiscal_receipts_enabled && envProvider !== 'VFD_API') {
    return new Response(JSON.stringify({ success: true, processed: 0, reason: 'DISABLED' }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const provider = createFiscalReceiptProvider(
    resolvedProviderName,
    String(cfg?.environment_name || 'production')
  );

  const { data: queue } = await adminClient
    .from('fiscal_receipts')
    .select('id, source_type, source_id, taxable_amount_tzs, vat_amount_tzs, attempt_count')
    .in('status', ['QUEUED', 'FAILED'])
    .lt('attempt_count', MAX_FISCAL_ATTEMPTS)
    .lte('next_retry_at', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(25);

  let confirmed = 0;
  let failed = 0;
  let escalated = 0;

  for (const row of queue || []) {
    const attempts = Number(row.attempt_count || 0) + 1;
    let errMsg = '';
    try {
      const result = await provider.submit({
        id: row.id,
        sourceType: row.source_type,
        sourceId: row.source_id,
        taxableAmountTzs: Number(row.taxable_amount_tzs || 0),
        vatAmountTzs: Number(row.vat_amount_tzs || 0),
      });

      if (result.status === 'CONFIRMED') {
        await adminClient
          .from('fiscal_receipts')
          .update({
            status: 'CONFIRMED',
            provider: provider.name,
            attempt_count: attempts,
            receipt_number: result.receiptNumber || null,
            verification_code: result.verificationCode || null,
            qr_payload: result.qrPayload || null,
            provider_response: result.rawResponse || null,
            last_error: null,
            confirmed_at: new Date().toISOString(),
          })
          .eq('id', row.id);
        confirmed += 1;
        continue;
      }

      errMsg = result.errorMessage || 'Provider declined';
    } catch (err: unknown) {
      errMsg = err instanceof Error ? err.message : 'Unknown provider error';
    }

    // Exponential backoff: 1m, 2m, 4m, 8m, 16m, 32m (capped at 60m)
    const backoffMs = Math.min(3600_000, Math.pow(2, Math.max(0, attempts - 1)) * 60_000);
    await adminClient
      .from('fiscal_receipts')
      .update({
        status: 'FAILED',
        provider: provider.name,
        attempt_count: attempts,
        last_error: errMsg,
        next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
      })
      .eq('id', row.id);
    failed += 1;

    if (attempts >= MAX_FISCAL_ATTEMPTS) {
      await adminClient.rpc('record_fiscal_failure_escalation_secure', {
        p_fiscal_receipt_id: row.id,
        p_error: errMsg,
      });
      escalated += 1;
    }
  }

  return new Response(
    JSON.stringify({ success: true, confirmed, failed, escalated, provider: provider.name }),
    { headers: { 'Content-Type': 'application/json' } }
  );
}));
