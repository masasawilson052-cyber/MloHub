/**
 * Prompt P3-4 Live Server Verification & Fixture Test Script
 * Strictly refuses the production Supabase URL (rrebkpeumvqffuwtqvje).
 * Verifies:
 *  1. get_portal_workspace returns canonical rating_summary, verification_summary, today_summary
 *  2. get_branch_day_summary returns exact integer TZS & in_progress_orders_count
 *  3. get_portal_order returns server earnings_breakdown (food_value, delivery_share, commission, you_receive, customer_total)
 *  4. get_restaurant_analytics returns server totals, orders_by_day, orders_by_hour, top_dishes, slow_dishes, cancellations, customers (no PII)
 *  5. CHEF is refused 403 on get_restaurant_analytics
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvStaging(): Record<string, string> {
  const out: Record<string, string> = {};
  const p = path.join(process.cwd(), '.env.staging');
  if (fs.existsSync(p)) {
    for (const l of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return out;
}

function loadDemoCreds() {
  const text = fs.readFileSync(path.join(process.cwd(), 'docs/demo-accounts.local.md'), 'utf8');
  const findPass = (email: string) => {
    const line = text.split(/\r?\n/).find((l) => l.includes(email));
    if (!line) return '';
    const cols = line.split('|').map((c) => c.trim().replace(/^`|`$/g, ''));
    const idx = cols.findIndex((c) => c.includes(email));
    return idx >= 0 && cols[idx + 2] ? cols[idx + 2] : '';
  };
  return {
    ownerEmail: 'demo.owner@mlohub.demo',
    ownerPass: findPass('demo.owner@mlohub.demo'),
    chefEmail: 'demo.chef@mlohub.demo',
    chefPass: findPass('demo.chef@mlohub.demo'),
  };
}

let passed = 0;
let failed = 0;
function assert(cond: boolean, name: string) {
  if (cond) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

async function main() {
  const env = loadEnvStaging();
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || env.EXPO_PUBLIC_SUPABASE_URL || '';
  const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !anon) throw new Error('Missing staging Supabase URL/anon key');
  if (url.includes('rrebkpeumvqffuwtqvje')) throw new Error('REFUSED: Cannot run P3-4 test against production!');

  const creds = loadDemoCreds();
  const owner = createClient(url, anon, { auth: { persistSession: false } });
  const { data: oAuth, error: oErr } = await owner.auth.signInWithPassword({
    email: creds.ownerEmail,
    password: creds.ownerPass,
  });
  if (oErr || !oAuth.session) throw new Error('Owner sign-in failed: ' + oErr?.message);

  const { data: mems } = await owner
    .from('restaurant_members')
    .select('restaurant_id')
    .eq('user_id', oAuth.user.id)
    .eq('is_active', true)
    .limit(1);
  const restId = mems![0].restaurant_id;

  console.log('\n=== P3-4 Live Server Numbers Verification (staging) ===');

  // 1. Workspace canonical fields
  const { data: ws, error: wsErr } = await owner.rpc('get_portal_workspace', {
    p_restaurant_id: restId,
    p_branch_id: null,
  });
  if (wsErr) console.error('wsErr:', wsErr.message);
  assert(!wsErr && Boolean(ws), 'get_portal_workspace succeeded');
  assert(Boolean(ws?.rating_summary), 'get_portal_workspace returns canonical rating_summary');
  assert(Boolean(ws?.verification_summary), 'get_portal_workspace returns canonical verification_summary');
  assert(
    ws?.rating_summary?.count === ws?.restaurant?.reviews_count,
    `rating_summary.count (${ws?.rating_summary?.count}) matches restaurant.reviews_count (${ws?.restaurant?.reviews_count})`
  );

  // 2. Branch day summary
  const branchId = ws.branches[0].id;
  const { data: daySum, error: dsErr } = await owner.rpc('get_branch_day_summary', {
    p_branch_id: branchId,
    p_date: null,
  });
  assert(!dsErr && Boolean(daySum), 'get_branch_day_summary succeeded');
  assert(daySum?.can_view_finance === true, 'OWNER receives finance fields in get_branch_day_summary');
  assert(Number.isInteger(daySum?.food_sales_tzs), `food_sales_tzs is integer TZS (${daySum?.food_sales_tzs})`);
  assert(Number.isInteger(daySum?.you_receive_tzs), `you_receive_tzs is integer TZS (${daySum?.you_receive_tzs})`);
  assert(typeof daySum?.in_progress_orders_count === 'number', `in_progress_orders_count returned (${daySum?.in_progress_orders_count})`);

  // 3. Order earnings_breakdown from get_portal_order
  const { data: hist } = await owner.rpc('get_portal_order_history', {
    p_restaurant_id: restId,
    p_branch_id: null,
    p_page: 1,
    p_page_size: 5,
  });
  const sampleOrder = (hist?.items || ws?.active_orders || [])[0];
  if (sampleOrder?.id) {
    const { data: ord, error: ordErr } = await owner.rpc('get_portal_order', { p_order_id: sampleOrder.id });
    assert(!ordErr && Boolean(ord?.earnings_breakdown), `get_portal_order returns earnings_breakdown for #${ord?.order_number}`);
    const eb = ord.earnings_breakdown;
    assert(Number.isInteger(eb.food_value_tzs) && Number.isInteger(eb.you_receive_tzs), `earnings_breakdown uses integer TZS (food=${eb.food_value_tzs}, you_receive=${eb.you_receive_tzs})`);
    assert(typeof eb.commission_reason === 'string' && eb.commission_reason.length > 0, `commission_reason present: "${eb.commission_reason}"`);
    assert(Number.isInteger(eb.customer_total_tzs), `customer_total_tzs present (${eb.customer_total_tzs})`);
  }

  // 4. Server analytics (30 days)
  const { data: an, error: anErr } = await owner.rpc('get_restaurant_analytics', {
    p_restaurant_id: restId,
    p_branch_id: null,
    p_from: null,
    p_to: null,
  });
  if (anErr) console.error('anErr:', anErr.message);
  assert(!anErr && Boolean(an?.totals), 'get_restaurant_analytics succeeded for OWNER');
  assert(Array.isArray(an?.orders_by_day) && Array.isArray(an?.orders_by_hour), 'Returns orders_by_day and orders_by_hour');
  assert(Array.isArray(an?.top_dishes) && Array.isArray(an?.slow_dishes), 'Returns top_dishes and slow_dishes');
  assert(
    typeof an?.customers?.new_customers === 'number' && typeof an?.customers?.repeat_customers === 'number',
    `Returns customer counts only (new=${an?.customers?.new_customers}, repeat=${an?.customers?.repeat_customers})`
  );

  // 5. CHEF refused 403 on get_restaurant_analytics and gets NULL finance in get_branch_day_summary
  if (creds.chefPass) {
    const chef = createClient(url, anon, { auth: { persistSession: false } });
    const { data: cAuth } = await chef.auth.signInWithPassword({ email: creds.chefEmail, password: creds.chefPass });
    if (cAuth?.session) {
      const { error: chefAnErr } = await chef.rpc('get_restaurant_analytics', { p_restaurant_id: restId });
      assert(Boolean(chefAnErr) && chefAnErr!.message.includes('403'), 'CHEF refused 403 on get_restaurant_analytics');
      const { data: chefDay } = await chef.rpc('get_branch_day_summary', { p_branch_id: branchId, p_date: null });
      assert(chefDay?.can_view_finance === false && chefDay?.you_receive_tzs === null, 'CHEF receives NULL finance fields in get_branch_day_summary');
    }
  }

  console.log(`\n=== P3-4 Live Server Verification: ${passed} Passed | ${failed} Failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
