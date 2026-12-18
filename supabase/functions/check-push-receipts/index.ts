import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildExpoHeaders } from '../process-notification-outbox/channels/pushLogic.ts';
import { chunkReceiptIds, ExpoReceiptItem, mapReceiptOutcome } from './receiptLogic.ts';

const jsonHeaders = { 'Content-Type': 'application/json' };
const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });

Deno.serve(withObserve('check-push-receipts', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return response(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const workerSecret = Deno.env.get('NOTIFICATION_WORKER_SECRET');
  if (!serviceRoleKey || !supabaseUrl || !workerSecret || req.headers.get('x-worker-secret') !== workerSecret) {
    return response(401, { success: false, error: 'WORKER_UNAUTHORIZED' });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const now = Date.now();
  const cutoff23h = new Date(now - 23 * 3600 * 1000).toISOString();
  const cutoff15m = new Date(now - 15 * 60 * 1000).toISOString();

  // 1. Mark tickets older than 23h still in PROVIDER_ACCEPTED as EXPIRED
  const { data: expiredRows } = await admin
    .from('notification_deliveries')
    .update({ status: 'EXPIRED', last_attempt_at: new Date().toISOString() })
    .eq('channel', 'PUSH')
    .eq('provider', 'EXPO')
    .eq('status', 'PROVIDER_ACCEPTED')
    .lt('last_attempt_at', cutoff23h)
    .select('id');

  // 2. Fetch tickets 15m - 23h old
  const { data: pending, error: fetchErr } = await admin
    .from('notification_deliveries')
    .select('id, provider_message_id, recipient_address')
    .eq('channel', 'PUSH')
    .eq('provider', 'EXPO')
    .eq('status', 'PROVIDER_ACCEPTED')
    .gte('last_attempt_at', cutoff23h)
    .lte('last_attempt_at', cutoff15m)
    .not('provider_message_id', 'is', null)
    .limit(2000);
  if (fetchErr) return response(503, { success: false, error: 'RECEIPT_QUERY_FAILED' });

  const byTicketId = new Map<string, { id: string; recipient_address: string }>();
  for (const row of pending || []) {
    if (row.provider_message_id) {
      byTicketId.set(row.provider_message_id, { id: row.id, recipient_address: row.recipient_address });
    }
  }

  const headers = buildExpoHeaders(Deno.env.get('EXPO_ACCESS_TOKEN'));
  let delivered = 0;
  let failedPermanent = 0;

  for (const chunk of chunkReceiptIds(Array.from(byTicketId.keys()), 1000)) {
    const res = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: chunk }),
    });
    const json = await res.json().catch(() => ({}));
    const receipts: Record<string, ExpoReceiptItem> = json?.data || {};

    for (const ticketId of chunk) {
      const outcome = mapReceiptOutcome(receipts[ticketId]);
      const meta = byTicketId.get(ticketId);
      if (!outcome || !meta) continue;

      await admin
        .from('notification_deliveries')
        .update({
          status: outcome.status,
          error_code: outcome.errorCode,
          error_message: outcome.errorMessage,
          delivered_at: outcome.status === 'PROVIDER_DELIVERED' ? new Date().toISOString() : null,
          provider_response: receipts[ticketId] || {},
        })
        .eq('id', meta.id);

      if (outcome.status === 'PROVIDER_DELIVERED') delivered += 1;
      else failedPermanent += 1;

      if (outcome.revokeToken) {
        await admin.rpc('revoke_push_token', { p_token: meta.recipient_address });
      }
    }
  }

  return response(200, {
    success: true,
    expired: (expiredRows || []).length,
    checked: byTicketId.size,
    delivered,
    failedPermanent,
  });
}));
