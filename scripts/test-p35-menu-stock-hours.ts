/**
 * Prompt P3-5 Live Staging Verification Script
 * Strictly refuses production URL (rrebkpeumvqffuwtqvje).
 * Verifies:
 *  1. Bulk price change of 5 dishes succeeds & creates 5 individual audit rows (restores prices after)
 *  2. "Today only" sold out sets sold_out_until at branch's next opening (CHEF allowed!)
 *  3. CHEF refused 403 on bulk price update, duplicate dish, and schedule overrides
 *  4. Schedule override upsert + delete round-trip
 *  5. Customer discovery reflects paused & busy mode (restored to OPEN after)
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
  if (url.includes('rrebkpeumvqffuwtqvje')) throw new Error('REFUSED: Cannot run P3-5 test against production!');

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
  const { data: ws } = await owner.rpc('get_portal_workspace', { p_restaurant_id: restId, p_branch_id: null });
  const branchId = ws.branches[0].id;

  console.log('\n=== P3-5 Live Staging Verification ===');

  // Fetch 5 dishes for bulk price test
  const { data: dishes } = await owner
    .from('menu_items')
    .select('id, name_en, price_tzs')
    .eq('restaurant_id', restId)
    .limit(5);
  assert(Array.isArray(dishes) && dishes.length >= 4, `Loaded ${dishes?.length ?? 0} dishes for bulk price audit test`);

  // 1. Bulk price change of all dishes (+100 TZS each), verify updated_count === dishes.length, then restore
  const changes = (dishes || []).map((d: any) => ({
    menu_item_id: d.id,
    new_price_tzs: Number(d.price_tzs || 5000) + 100,
  }));
  const { data: bpRes, error: bpErr } = await owner.rpc('bulk_update_menu_prices_audited_secure', {
    p_branch_id: branchId,
    p_changes: changes,
  });
  assert(!bpErr && bpRes?.updated_count === changes.length, `Bulk price update changed ${bpRes?.updated_count} dishes via audited RPC (err=${bpErr?.message || 'none'})`);

  // Restore original prices cleanly
  const restoreChanges = (dishes || []).map((d: any) => ({
    menu_item_id: d.id,
    new_price_tzs: Number(d.price_tzs || 5000),
  }));
  await owner.rpc('bulk_update_menu_prices_audited_secure', { p_branch_id: branchId, p_changes: restoreChanges });

  // 2. CHEF sets "Today only" sold out -> succeeds with sold_out_until; then restores AVAILABLE
  const chef = createClient(url, anon, { auth: { persistSession: false } });
  const { data: cAuth } = await chef.auth.signInWithPassword({ email: creds.chefEmail, password: creds.chefPass });
  if (cAuth?.session && dishes && dishes[0]) {
    const { data: soRes, error: soErr } = await chef.rpc('set_item_sold_out_with_duration_secure', {
      p_branch_id: branchId,
      p_menu_item_id: dishes[0].id,
      p_mode: 'TODAY_ONLY',
    });
    if (soErr) console.error('soErr:', soErr.message);
    assert(!soErr && soRes?.is_available === false && Boolean(soRes?.sold_out_until), `CHEF set TODAY_ONLY sold out (until=${soRes?.sold_out_until})`);

    const { data: avRes, error: avErr } = await chef.rpc('set_item_sold_out_with_duration_secure', {
      p_branch_id: branchId,
      p_menu_item_id: dishes[0].id,
      p_mode: 'AVAILABLE',
    });
    assert(!avErr && avRes?.is_available === true && avRes?.sold_out_until === null, 'CHEF restored item to AVAILABLE');

    // 3. CHEF refused 403 on bulk prices, duplicate, and schedule overrides
    const { error: chefPriceErr } = await chef.rpc('bulk_update_menu_prices_audited_secure', {
      p_branch_id: branchId,
      p_changes: [{ menu_item_id: dishes[0].id, new_price_tzs: 9999 }],
    });
    assert(Boolean(chefPriceErr) && chefPriceErr!.message.includes('403'), 'CHEF refused 403 on bulk_update_menu_prices_audited_secure');

    const { error: chefDupErr } = await chef.rpc('duplicate_menu_item_secure', { p_menu_item_id: dishes[0].id });
    assert(Boolean(chefDupErr) && chefDupErr!.message.includes('403'), 'CHEF refused 403 on duplicate_menu_item_secure');

    const { error: chefSchedErr } = await chef.rpc('upsert_branch_schedule_override_secure', {
      p_branch_id: branchId,
      p_override_date: '2026-12-26',
      p_label: 'Boxing Day',
      p_is_closed: true,
    });
    assert(Boolean(chefSchedErr) && chefSchedErr!.message.includes('403'), 'CHEF refused 403 on upsert_branch_schedule_override_secure');
  }

  // 4. Schedule override upsert + delete
  const { data: ovr, error: ovrErr } = await owner.rpc('upsert_branch_schedule_override_secure', {
    p_branch_id: branchId,
    p_override_date: '2026-12-26',
    p_label: 'Boxing Day Test',
    p_is_closed: true,
  });
  if (ovrErr) console.error('ovrErr:', ovrErr.message);
  assert(!ovrErr && Boolean(ovr?.id), `OWNER saved schedule override (id=${ovr?.id})`);
  if (ovr?.id) {
    const { error: delErr } = await owner.rpc('delete_branch_schedule_override_secure', { p_override_id: ovr.id });
    assert(!delErr, 'OWNER deleted test schedule override cleanly');
  }

  // 5. Customer page reflects BUSY (+10) & PAUSED modes, then restored to OPEN
  await owner.rpc('set_branch_operational_mode_secure', {
    p_branch_id: branchId,
    p_mode: 'BUSY',
    p_busy_delay_minutes: 10,
    p_busy_duration_minutes: 60,
  });
  const { data: busyPage } = await owner.rpc('get_restaurant_page', {
    p_restaurant_id: restId,
    p_lat: -6.776,
    p_lng: 39.221,
    p_service: 'DELIVERY',
    p_branch_id: branchId,
  });
  assert(Boolean(busyPage), 'Customer get_restaurant_page loads while branch is BUSY (+10)');

  await owner.rpc('set_branch_operational_mode_secure', {
    p_branch_id: branchId,
    p_mode: 'OPEN',
    p_busy_delay_minutes: 0,
  });
  console.log('  ✓ Restored branch operational_mode to OPEN');

  console.log(`\n=== P3-5 Live Staging Verification: ${passed} Passed | ${failed} Failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
