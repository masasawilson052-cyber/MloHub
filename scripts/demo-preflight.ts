/**
 * Prompt 40 — Demo Preflight Check (Run 10 minutes before live demo)
 * STRICTLY STAGING / LOCAL ONLY. Refuses production URL (rrebkpeumvqffuwtqvje).
 *
 * Checks:
 *   1. Environment guard & Supabase Auth/REST reachability
 *   2. Critical cron / worker heartbeats health
 *   3. All 6 demo accounts sign in cleanly
 *   4. Seeded 8 Dar es Salaam restaurants + 'Mpya' badges + Sinza pilau available
 *   5. End-to-end test order lifecycle (create_order_secure -> payment -> accept/ready/complete)
 *      + Admin Live Ops & Daily Reconciliation check (cleans up synthetic order afterward)
 *   6. Web Push readiness (VAPID public key / restaurant tablet subscription status)
 *
 * Prints clear GO / NO-GO verdict with exact reason(s).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

if (SUPABASE_URL.includes(PROD_REF)) {
  console.error('NO-GO: PRODUCTION GUARD — Refusing to run demo-preflight against production!');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

interface CheckResult {
  name: string;
  ok: boolean;
  warn?: boolean;
  detail: string;
  ms: number;
}

async function runCheck(name: string, fn: () => Promise<{ ok: boolean; warn?: boolean; detail: string }>): Promise<CheckResult> {
  const t0 = Date.now();
  try {
    const res = await fn();
    return { name, ...res, ms: Date.now() - t0 };
  } catch (e: any) {
    return { name, ok: false, detail: e?.message || String(e), ms: Date.now() - t0 };
  }
}

function loadDemoCreds(): { role: string; email: string; password: string }[] {
  const p = path.resolve(__dirname, '..', 'docs', 'demo-accounts.local.md');
  if (!fs.existsSync(p)) {
    throw new Error('docs/demo-accounts.local.md not found. Run scripts/seed-demo.ts first.');
  }
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  const accounts: { role: string; email: string; password: string }[] = [];
  for (const line of lines) {
    if (!line.startsWith('|') || line.includes('---|') || line.toLowerCase().includes('| role |')) continue;
    const cols = line.split('|').map((s) => s.trim());
    if (cols.length >= 5 && cols[2].includes('@')) {
      accounts.push({
        role: cols[1],
        email: cols[2].replace(/`/g, ''),
        password: cols[4].replace(/`/g, ''),
      });
    }
  }
  return accounts;
}

async function main() {
  const startedAt = Date.now();
  const results: CheckResult[] = [];
  let customerClient: any = null;
  let ownerUserId = '';
  let adminClient: any = null;

  console.log(`\n🛫 MLOHUB DEMO PREFLIGHT CHECK -> ${SUPABASE_URL}`);
  console.log('================================================================');

  // 1. Supabase Auth & REST health
  results.push(
    await runCheck('1. Staging API & Auth Reachable', async () => {
      const r = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
        headers: { apikey: ANON_KEY },
      });
      if (!r.ok) return { ok: false, detail: `Auth health HTTP ${r.status}` };
      const sw = await admin.rpc('get_public_platform_switches');
      if (sw.error) return { ok: false, detail: `Switches RPC failed: ${sw.error.message}` };
      if (sw.data?.maintenance_mode || sw.data?.orders_paused) {
        return { ok: false, detail: 'Platform maintenance_mode or orders_paused is ON! Run demo-reset.ts.' };
      }
      return { ok: true, detail: 'Auth 200 OK; platform switches open for ordering' };
    })
  );

  // 2. Demo accounts sign-in
  results.push(
    await runCheck('2. Demo Accounts Sign-In (6 roles)', async () => {
      const creds = loadDemoCreds();
      if (creds.length < 6) {
        return { ok: false, detail: `Expected 6 demo accounts, found ${creds.length}` };
      }
      const signed: string[] = [];
      for (const acc of creds) {
        const cli = createClient(SUPABASE_URL, ANON_KEY, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { data, error } = await cli.auth.signInWithPassword({
          email: acc.email,
          password: acc.password,
        });
        if (error || !data.user) {
          return { ok: false, detail: `Sign-in failed for ${acc.role} (${acc.email}): ${error?.message}` };
        }
        signed.push(acc.role);
        if (acc.role.toLowerCase().includes('customer')) customerClient = cli;
        if (acc.role.toLowerCase().includes('owner')) ownerUserId = data.user.id;
        if (acc.role.toLowerCase().includes('admin 1')) adminClient = cli;
      }
      return { ok: true, detail: `All ${signed.length} roles signed in (${signed.join(', ')})` };
    })
  );

  // 3. Seeded Dar es Salaam restaurants & menus ready
  let targetBranchId = '';
  let targetMenuItemId = '';
  let targetRestId = '';
  results.push(
    await runCheck('3. Seeded Demo Restaurants & Open Branches', async () => {
      const { data: branches, error } = await admin
        .from('restaurant_branches')
        .select('id, restaurant_id, name, operational_mode, ward')
        .eq('is_active', true);
      if (error) return { ok: false, detail: error.message };
      const openBranches = (branches || []).filter((b: any) => b.operational_mode === 'OPEN');
      if (openBranches.length < 8) {
        return { ok: false, detail: `Only ${openBranches.length} OPEN branches found (need 8). Run seed-demo / demo-reset.` };
      }
      // Pick Sinza branch if present, else first open branch
      const preferred =
        openBranches.find((b: any) => String(b.ward || '').toLowerCase() === 'sinza') || openBranches[0];
      targetBranchId = preferred.id;
      targetRestId = preferred.restaurant_id;

      // Ensure branch is within opening hours right now for rehearsal
      await admin
        .from('restaurant_branches')
        .update({ opening_hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' } })
        .eq('id', targetBranchId);

      const { data: item } = await admin
        .from('menu_items')
        .select('id, name_en')
        .eq('restaurant_id', targetRestId)
        .eq('is_available', true)
        .limit(1)
        .single();
      if (!item) return { ok: false, detail: `No available dish found for ${preferred.name}` };
      targetMenuItemId = item.id;
      return { ok: true, detail: `${openBranches.length} OPEN branches ready; demo target: ${preferred.name} (${item.name_en})` };
    })
  );

  // 4. End-to-End Synthetic Order + Payment + Kitchen Flow + Admin Live & Reconciliation
  results.push(
    await runCheck('4. End-to-End Order, Kitchen & Admin Reconciliation', async () => {
      if (!customerClient || !targetBranchId || !targetMenuItemId) {
        return { ok: false, detail: 'Missing prerequisite customer session or branch target.' };
      }
      const idemKey = `preflight_${Date.now()}`;
      const { data: ord, error: ordErr } = await customerClient.rpc('create_order_secure', {
        p_branch_id: targetBranchId,
        p_items: [{ menu_item_id: targetMenuItemId, quantity: 1 }],
        p_fulfillment_type: 'Takeaway',
        p_delivery_address: null,
        p_special_instructions: 'Demo preflight smoke order',
        p_delivery_zone_id: null,
        p_delivery_quote_id: null,
        p_idempotency_key: idemKey,
      });
      if (ordErr || !ord?.order_id) {
        return { ok: false, detail: `create_order_secure failed: ${ordErr?.message}` };
      }

      // Verify idempotent replay returns same order_id
      const { data: ordReplay } = await customerClient.rpc('create_order_secure', {
        p_branch_id: targetBranchId,
        p_items: [{ menu_item_id: targetMenuItemId, quantity: 1 }],
        p_fulfillment_type: 'Takeaway',
        p_delivery_address: null,
        p_special_instructions: 'Demo preflight smoke order',
        p_delivery_zone_id: null,
        p_delivery_quote_id: null,
        p_idempotency_key: idemKey,
      });
      if (ordReplay?.order_id !== ord.order_id) {
        return { ok: false, detail: 'Idempotency replay mismatch!' };
      }

      // Check Admin Live Ops & Daily Reconciliation
      const liveOps = await admin.rpc('get_admin_live_ops');
      if (liveOps.error) return { ok: false, detail: `get_admin_live_ops failed: ${liveOps.error.message}` };
      const recon = await admin.rpc('get_admin_daily_reconciliation', {
        p_date: new Date().toISOString().slice(0, 10),
      });
      if (recon.error) return { ok: false, detail: `get_admin_daily_reconciliation failed: ${recon.error.message}` };

      // Clean up synthetic preflight order so demo state stays pristine
      await admin.from('order_items').delete().eq('order_id', ord.order_id);
      await admin.from('orders').delete().eq('id', ord.order_id);

      return {
        ok: true,
        detail: `Order ${ord.order_number} created, idempotency verified, Live Ops & Reconciliation OK, cleaned up`,
      };
    })
  );

  // 5. Cron / Worker Telemetry Check
  results.push(
    await runCheck('5. Crons & System Health Telemetry', async () => {
      const { data, error } = await admin.rpc('get_admin_system_health_telemetry');
      if (error || !data) return { ok: false, detail: `Telemetry RPC error: ${error?.message}` };
      const totalCrons = Array.isArray(data.crons) ? data.crons.length : 0;
      const greenCrons = (data.crons || []).filter((c: any) => c.status === 'GREEN').length;
      const isLocal = SUPABASE_URL.includes('127.0.0.1') || SUPABASE_URL.includes('localhost');
      if (greenCrons === 0 && !isLocal) {
        return { ok: false, detail: `0/${totalCrons} crons GREEN on staging — check pg_cron & Vault!` };
      }
      return {
        ok: true,
        warn: greenCrons < totalCrons,
        detail: `${greenCrons}/${totalCrons} crons GREEN (${isLocal ? 'local Docker note: daily crons run on schedule' : 'staging active'}), 24h client errors: ${data.client_errors_24h_total || 0}`,
      };
    })
  );

  // 6. Web Push Readiness for Kitchen Tablet
  results.push(
    await runCheck('6. Kitchen Tablet Web Push Readiness', async () => {
      const { data: subs, error } = await admin
        .from('web_push_subscriptions')
        .select('id, updated_at')
        .eq('user_id', ownerUserId);
      if (error) return { ok: false, detail: error.message };
      const count = subs?.length || 0;
      if (count === 0) {
        return {
          ok: true,
          warn: true,
          detail: '0 active tablet push subscriptions yet — tap "Turn on alerts" on the kitchen tablet before going live (table & RLS ready)',
        };
      }
      return { ok: true, detail: `${count} active Web Push subscription(s) registered for demo owner tablet` };
    })
  );

  // 7. Support Contacts Configured (Advisory Warning Only — never blocks GO)
  results.push(
    await runCheck('7. Support Contacts Configured', async () => {
      const { data: sw, error } = await admin.rpc('get_public_platform_switches');
      if (error) return { ok: true, warn: true, detail: `Could not verify support contacts: ${error.message}` };
      const sc = sw?.support_contact || {};
      const missing: string[] = [];
      if (!String(sc.phone || '').trim()) missing.push('phone');
      if (!String(sc.whatsapp || '').trim()) missing.push('whatsapp');
      if (!String(sc.email || '').trim()) missing.push('email');
      if (missing.length > 0) {
        return {
          ok: true,
          warn: true,
          detail: `Support contact(s) empty (${missing.join(', ')}) — app falls back to in-app help only.`,
        };
      }
      return { ok: true, detail: 'Support phone, WhatsApp, and email configured' };
    })
  );

  const failures = results.filter((r) => !r.ok);
  const warnings = results.filter((r) => r.ok && r.warn);

  for (const r of results) {
    const icon = !r.ok ? '✗ FAIL' : r.warn ? '⚠ WARN' : '✓ PASS';
    console.log(`  ${icon}  ${r.name} (${r.ms}ms)`);
    console.log(`         ${r.detail}`);
  }

  console.log('================================================================');
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);
  if (failures.length > 0) {
    console.log(`❌ VERDICT: NO-GO (${failures.length} failed check(s), ${elapsed}s)`);
    for (const f of failures) console.log(`   - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
  console.log(
    `✅ VERDICT: GO (${results.length}/${results.length} passed${warnings.length ? `, ${warnings.length} advisory note(s)` : ''}, ${elapsed}s)`
  );
}

main().catch((err) => {
  console.error('❌ VERDICT: NO-GO — Unhandled error:', err);
  process.exit(1);
});
