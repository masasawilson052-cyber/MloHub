import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';

function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return {};
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return {};
  }
}

/**
 * Escapes CSV cells against spreadsheet formula injection (=, +, -, @, tab, CR)
 * and standard RFC 4180 quoting.
 */
function safeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

Deno.serve(withObserve('export-payout-batch-csv', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const replyJson = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return replyJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  try {
    const auth = req.headers.get('Authorization');
    if (!auth?.startsWith('Bearer ')) {
      return replyJson(401, { success: false, error: 'UNAUTHORIZED' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return replyJson(500, { success: false, error: 'SERVER_CONFIGURATION_ERROR' });
    }

    const token = auth.slice(7);
    const jwtPayload = decodeJwtPayload(token);
    if (jwtPayload.aal !== 'aal2') {
      return replyJson(403, {
        success: false,
        error: 'AAL2_REQUIRED',
        message: 'Two-factor authentication (AAL2) is required to export payout batch CSV.',
      });
    }

    const authClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user }, error: userErr } = await authClient.auth.getUser(token);
    if (userErr || !user) {
      return replyJson(401, { success: false, error: 'INVALID_SESSION' });
    }

    const { data: permitted, error: permErr } = await authClient.rpc('has_admin_permission', {
      p_permission: 'finance.approve',
    });
    if (permErr || !permitted) {
      return replyJson(403, {
        success: false,
        error: 'ADMIN_PERMISSION_REQUIRED',
        message: 'Permission finance.approve with MFA AAL2 is required to export payout batch CSV.',
      });
    }

    const body = await req.json().catch(() => ({}));
    const batchId = typeof body?.batchId === 'string' ? body.batchId.trim() : '';
    if (!batchId) {
      return replyJson(400, { success: false, error: 'INVALID_BATCH_ID' });
    }

    // Decrypt strictly inside Postgres Vault via service_role helper; never log account numbers
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data, error } = await adminClient.rpc('_export_manual_payout_batch_rows_internal', {
      p_batch_id: batchId,
      p_admin_id: user.id,
    });

    if (error || !data) {
      return replyJson(403, {
        success: false,
        error: 'EXPORT_FAILED',
        message: error?.message || 'Failed to export batch.',
      });
    }

    const batchCode = String(data.batch_code || batchId);
    const rows = Array.isArray(data.rows) ? data.rows : [];

    // Selcom bulk / bank transfer CSV format (documented as assumption in docs/payouts.md)
    const header = [
      'reference',
      'item_type',
      'recipient_name',
      'provider',
      'account_number',
      'amount_tzs',
      'currency',
    ].join(',');

    const lines = rows.map((r: Record<string, unknown>) =>
      [
        safeCsvCell(r.reference),
        safeCsvCell(r.item_type),
        safeCsvCell(r.recipient_name),
        safeCsvCell(r.provider),
        safeCsvCell(r.account_number),
        safeCsvCell(r.amount_tzs),
        safeCsvCell(r.currency || 'TZS'),
      ].join(',')
    );

    const csv = [header, ...lines].join('\r\n') + '\r\n';
    const safeFilename = `${batchCode.replace(/[^A-Za-z0-9_-]/g, '_')}.csv`;

    return new Response(csv, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Pragma': 'no-cache',
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return replyJson(500, { success: false, error: 'INTERNAL_ERROR', message: msg });
  }
}));
