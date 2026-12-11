/**
 * Integration test for Prompt 34: Restaurant Health Score & Fair Escalation
 * Migration: 20261211000009_restaurant_health_score_and_fair_actions.sql
 *
 * Verifies:
 *  1. Access control: CHEF cannot read restaurant health (403); non-admin cannot read admin health board (403).
 *  2. 19-order restaurant (even with 50% cancels) gets level='INSUFFICIENT_DATA' and NO action on nightly run.
 *  3. 25%-issue restaurant (20 paid orders: 5 avoidable cancels) gets AT_RISK:
 *     - First nightly window (T0): sends 1 warning (SMS + event + audit_logs), boost stays ENABLED.
 *     - Mid-window (T0 + 3d): still warned once, boost stays ENABLED.
 *     - Second 7-day window (T0 + 8d): boost is suppressed (health_boost_suppressed=true,
 *       is_restaurant_eligible_for_new_boost=false), restaurant stays active & published (NEVER auto-deactivated).
 *  4. Public holiday exclusion: 5 cancelled orders on Tanzania Independence Day (2026-12-09) are excluded
 *     so a restaurant with 20 clean non-holiday orders stays GOOD (0% issue rate).
 *  5. REVIEW (35%+) restaurant is queued for human admin review, owner can reply with a note,
 *     and get_admin_restaurant_health_board returns it sorted at top with trend & timeline.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-restaurant-health.ts
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';

const PROD_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
  console.error('❌ Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_PROJECT_REF)) {
  console.error(`❌ REFUSING TO RUN against production project (${PROD_PROJECT_REF})!`);
  process.exit(1);
}

const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function createAuthedUser(
  email: string,
  password: string,
  role: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'ADMIN',
  phone: string
): Promise<{ id: string; client: SupabaseClient }> {
  const { data, error } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0] },
  });
  if (error || !data.user) throw new Error(`createUser failed for ${email}: ${error?.message}`);
  const id = data.user.id;
  await serviceClient
    .from('profiles')
    .update({
      full_name: `HealthTest ${role}`,
      role,
      roles: [role],
      account_type: role === 'ADMIN' ? 'ADMIN' : role === 'RESTAURANT_OWNER' ? 'RESTAURANT' : 'CUSTOMER',
      phone,
      language: 'sw',
    })
    .eq('id', id);
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw new Error(`signIn failed: ${signErr.message}`);
  return { id, client };
}

async function main() {
  console.log('\n===========================================================================');
  console.log('💚  MLOHUB PROMPT 34: RESTAURANT HEALTH SCORE & FAIR ESCALATION SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const createdUserIds: string[] = [];
  const createdRestIds: string[] = [];
  const createdBranchIds: string[] = [];
  const createdOrderIds: string[] = [];

  try {
    const owner = await createAuthedUser(`owner_hlth_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'RESTAURANT_OWNER', '+255755200100');
    const chef = await createAuthedUser(`chef_hlth_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'CUSTOMER', '+255755200200');
    const admin = await createAuthedUser(`admin_hlth_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714200300');
    createdUserIds.push(owner.id, chef.id, admin.id);

    const seedRest = async (tag: string, name: string, launchedAtIso: string) => {
      const id = `rest_hlth_${tag}_${suffix}`;
      createdRestIds.push(id);
      const { error } = await serviceClient.from('restaurants').insert({
        id,
        owner_id: owner.id,
        name,
        slug: `hlth-${tag}-${suffix}`,
        cuisine: 'Swahili',
        address: 'Kinondoni, Dar es Salaam',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        launched_at: launchedAtIso,
        kitchen_verified: true,
      });
      if (error) throw new Error(`seed rest ${tag} failed: ${error.message}`);
      await serviceClient.from('restaurant_members').insert([
        { restaurant_id: id, user_id: owner.id, role: 'OWNER', is_active: true },
        { restaurant_id: id, user_id: chef.id, role: 'CHEF', is_active: true },
      ]);
      const { data: br } = await serviceClient
        .from('restaurant_branches')
        .insert({ restaurant_id: id, name: 'Main', address: 'Kinondoni', phone: '+255755200100', is_active: true })
        .select('id')
        .single();
      createdBranchIds.push(br!.id);
      return { id, branchId: br!.id };
    };

    const bulkOrders = async (
      restId: string,
      branchId: string,
      prefix: string,
      count: number,
      template: (i: number) => Record<string, any>
    ) => {
      const rows = Array.from({ length: count }, (_, i) => {
        const oid = `ord_h_${prefix}_${i}_${suffix}`;
        createdOrderIds.push(oid);
        return {
          id: oid,
          order_number: `MLO-H-${prefix.toUpperCase()}-${i}-${suffix.slice(-3)}`,
          user_id: chef.id,
          restaurant_id: restId,
          branch_id: branchId,
          status: 'COMPLETED',
          payment_status: 'SUCCESS',
          dining_option: 'delivery',
          subtotal_tzs: 12000,
          total_tzs: 12000,
          ...template(i),
        };
      });
      const { error } = await serviceClient.from('orders').insert(rows);
      if (error) throw new Error(`seed orders ${prefix} failed: ${error.message}`);
    };

    // Anchor timestamp: 2026-12-10 12:00 EAT (so 2026-12-09 holiday is inside the 28-day window!)
    const t0 = new Date('2026-12-10T12:00:00+03:00');
    const t0Plus3d = new Date('2026-12-13T12:00:00+03:00');
    const t0Plus8d = new Date('2026-12-18T12:00:00+03:00');
    const regularDayIso = '2026-12-08T13:00:00+03:00'; // Regular non-holiday day inside [t0 - 28d, t0 + 8d]
    const holidayIso = '2026-12-09T13:00:00+03:00'; // Tanzania Independence Day (configured holiday!)
    const recentLaunchIso = '2026-12-05T10:00:00+03:00'; // Within 30 days so eligible for new boost!

    const r19 = await seedRest('19', `Small 19-Order Kitchen ${suffix}`, recentLaunchIso);
    const r25 = await seedRest('25', `AtRisk 25% Kitchen ${suffix}`, recentLaunchIso);
    const rHol = await seedRest('hol', `Holiday Safe Kitchen ${suffix}`, recentLaunchIso);
    const rRev = await seedRest('rev', `Review 35% Kitchen ${suffix}`, recentLaunchIso);

    // -------------------------------------------------------------------------
    // TEST 1: Role Guards (CHEF blocked, non-admin blocked from admin board)
    // -------------------------------------------------------------------------
    console.log('TEST 1: Role guards (CHEF & non-admin blocked)');
    const chefCall = await chef.client.rpc('compute_restaurant_health', { p_restaurant_id: r19.id, p_days: 28 });
    check(Boolean(chefCall.error) && /403|Forbidden/i.test(chefCall.error!.message), 'CHEF calling compute_restaurant_health gets 403');
    const nonAdminBoard = await owner.client.rpc('get_admin_restaurant_health_board');
    check(Boolean(nonAdminBoard.error) && /403|Forbidden/i.test(nonAdminBoard.error!.message), 'Owner calling get_admin_restaurant_health_board gets 403');

    // -------------------------------------------------------------------------
    // TEST 2: 19-order restaurant gets INSUFFICIENT_DATA & NO action
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: 19-order restaurant gets no action (INSUFFICIENT_DATA)');
    await bulkOrders(r19.id, r19.branchId, '19', 19, (i) => ({
      created_at: regularDayIso,
      status: i < 10 ? 'CANCELLED' : 'COMPLETED',
      cancellation_source: i < 10 ? 'RESTAURANT' : null,
      cancellation_reason: i < 10 ? 'Sold out' : null,
    }));

    const h19 = await owner.client.rpc('compute_restaurant_health', {
      p_restaurant_id: r19.id,
      p_days: 28,
      p_as_of: t0.toISOString(),
    });
    check(
      !h19.error && h19.data?.paid_orders_count === 19 && h19.data?.enough_orders === false && h19.data?.level === 'INSUFFICIENT_DATA',
      `19-order restaurant returns level=INSUFFICIENT_DATA (enough_orders=${h19.data?.enough_orders})`,
      h19.error?.message
    );

    // -------------------------------------------------------------------------
    // TEST 3: 25% AT_RISK restaurant -> 1st window warning ONLY, 2nd window loses boost
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: 25% AT_RISK restaurant gets 1 warning first, loses boost only after 2nd 7-day window');
    await bulkOrders(r25.id, r25.branchId, '25', 20, (i) => ({
      created_at: regularDayIso,
      status: i < 5 ? 'CANCELLED' : 'COMPLETED',
      cancellation_source: i < 4 ? 'RESTAURANT' : i === 4 ? 'SYSTEM' : null,
      cancellation_reason: i < 4 ? 'Sold out today' : i === 4 ? 'NOT_ACCEPTED_IN_TIME' : null,
      accept_by_at: i === 4 ? regularDayIso : null,
    }));

    // Seed Holiday restaurant: 20 clean regular orders + 5 cancelled orders ON 2026-12-09 holiday!
    await bulkOrders(rHol.id, rHol.branchId, 'holok', 20, () => ({
      created_at: regularDayIso,
      status: 'COMPLETED',
    }));
    await bulkOrders(rHol.id, rHol.branchId, 'holbad', 5, () => ({
      created_at: holidayIso,
      status: 'CANCELLED',
      cancellation_source: 'RESTAURANT',
      cancellation_reason: 'Holiday kitchen rush',
    }));

    // Seed Review (35%) restaurant: 20 paid orders, 7 cancelled
    await bulkOrders(rRev.id, rRev.branchId, 'rev', 20, (i) => ({
      created_at: regularDayIso,
      status: i < 7 ? 'CANCELLED' : 'COMPLETED',
      cancellation_source: i < 7 ? 'RESTAURANT' : null,
      cancellation_reason: i < 7 ? 'Too busy' : null,
    }));

    const h25 = await owner.client.rpc('compute_restaurant_health', {
      p_restaurant_id: r25.id,
      p_days: 28,
      p_as_of: t0.toISOString(),
    });
    check(
      !h25.error &&
        Number(h25.data?.operations_issue_rate_pct) === 25 &&
        h25.data?.level === 'AT_RISK' &&
        h25.data?.top_cause === 'SOLD_OUT' &&
        (h25.data?.worst_orders || []).length === 3,
      `25% restaurant returns level=AT_RISK, top_cause=SOLD_OUT, and 3 worst_orders`
    );

    // Nightly Run 1 at T0 (First window)
    const run1 = await serviceClient.rpc('run_nightly_restaurant_health_job', { p_as_of: t0.toISOString() });
    check(!run1.error && run1.data?.success === true, 'Nightly health job Run 1 (T0) completed', run1.error?.message);

    // Verify 19-order restaurant had ZERO actions & ZERO warnings
    const { data: ev19 } = await serviceClient.from('restaurant_health_events').select('id').eq('restaurant_id', r19.id);
    check((ev19 || []).length === 0, '19-order restaurant received 0 warnings/actions after nightly run');

    // Verify 25% restaurant received 1 warning, boost is STILL ENABLED!
    const { data: r25After1 } = await serviceClient
      .from('restaurants')
      .select('health_level, health_boost_suppressed, health_at_risk_since, is_active, is_published')
      .eq('id', r25.id)
      .single();
    const boostCheck1 = await serviceClient.rpc('is_restaurant_eligible_for_new_boost', {
      p_restaurant_id: r25.id,
      p_now: t0.toISOString(),
    });
    const { data: warnEv1 } = await serviceClient
      .from('restaurant_health_events')
      .select('id, event_type')
      .eq('restaurant_id', r25.id)
      .eq('event_type', 'AT_RISK_WARNING');
    const { data: warnSms } = await serviceClient
      .from('notification_deliveries')
      .select('id')
      .eq('idempotency_key', `health_warning:${r25.id}:2026-12-10:sms:${owner.id}`);

    check(
      r25After1?.health_level === 'AT_RISK' &&
        r25After1?.health_boost_suppressed === false &&
        boostCheck1.data === true &&
        (warnEv1 || []).length === 1 &&
        (warnSms || []).length === 1,
      'Window 1 (T0): 25% restaurant gets 1 warning + SMS, boost STILL ENABLED'
    );

    // Nightly Run 2 at T0 + 3 days (still inside first 7-day window -> boost STILL enabled, NO duplicate warning)
    await serviceClient.rpc('run_nightly_restaurant_health_job', { p_as_of: t0Plus3d.toISOString() });
    const { data: r25AfterMid } = await serviceClient.from('restaurants').select('health_boost_suppressed').eq('id', r25.id).single();
    const { data: warnEvMid } = await serviceClient
      .from('restaurant_health_events')
      .select('id')
      .eq('restaurant_id', r25.id)
      .eq('event_type', 'AT_RISK_WARNING');
    check(
      r25AfterMid?.health_boost_suppressed === false && (warnEvMid || []).length === 1,
      'Mid-window (T0 + 3d): boost STILL enabled and still only 1 warning sent'
    );

    // Nightly Run 3 at T0 + 8 days (Second 7-day window still AT_RISK -> boost REMOVED, never deactivated!)
    await serviceClient.rpc('run_nightly_restaurant_health_job', { p_as_of: t0Plus8d.toISOString() });
    const { data: r25After2 } = await serviceClient
      .from('restaurants')
      .select('health_boost_suppressed, is_active, is_published, verification_status')
      .eq('id', r25.id)
      .single();
    const boostCheck2 = await serviceClient.rpc('is_restaurant_eligible_for_new_boost', {
      p_restaurant_id: r25.id,
      p_now: t0Plus8d.toISOString(),
    });
    const { data: boostAudit } = await serviceClient
      .from('audit_logs')
      .select('id')
      .eq('target_id', r25.id)
      .eq('action', 'RESTAURANT_HEALTH_BOOST_REMOVED');

    check(
      r25After2?.health_boost_suppressed === true &&
        boostCheck2.data === false &&
        r25After2?.is_active === true &&
        r25After2?.is_published === true &&
        (boostAudit || []).length === 1,
      'Second 7-day window (T0 + 8d): discovery boost removed & audited; restaurant stays active & orderable'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Public holidays are excluded from health windows
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: Public holidays excluded from health computation');
    const hHol = await owner.client.rpc('compute_restaurant_health', {
      p_restaurant_id: rHol.id,
      p_days: 28,
      p_as_of: t0.toISOString(),
    });
    check(
      !hHol.error &&
        hHol.data?.paid_orders_count === 20 &&
        hHol.data?.avoidable_cancels_count === 0 &&
        Number(hHol.data?.operations_issue_rate_pct) === 0 &&
        hHol.data?.level === 'GOOD',
      `5 cancelled orders on holiday 2026-12-09 excluded -> paid=20, cancels=0, level=GOOD`
    );

    // -------------------------------------------------------------------------
    // TEST 5: REVIEW queue (no auto-deactivation), owner reply & admin board
    // -------------------------------------------------------------------------
    console.log('\nTEST 5: REVIEW queue, owner reply note & admin health board');
    const { data: rRevRow } = await serviceClient
      .from('restaurants')
      .select('health_level, health_review_queued_at, is_active, verification_status')
      .eq('id', rRev.id)
      .single();
    check(
      rRevRow?.health_level === 'REVIEW' &&
        Boolean(rRevRow?.health_review_queued_at) &&
        rRevRow?.is_active === true &&
        rRevRow?.verification_status === 'VERIFIED',
      '35% restaurant queued for REVIEW without automatic suspension/deactivation'
    );

    const replyRes = await owner.client.rpc('owner_reply_restaurant_health_secure', {
      p_restaurant_id: rRev.id,
      p_note: 'Our gas cylinder ran out on Tuesday; we added a backup cylinder and trained kitchen staff.',
    });
    check(!replyRes.error && replyRes.data?.success === true, 'Owner submitted reply note to health review', replyRes.error?.message);

    const boardRes = await admin.client.rpc('get_admin_restaurant_health_board');
    const boardRows: any[] = boardRes.data?.restaurants || [];
    const revInBoard = boardRows.find((r) => r.restaurant_id === rRev.id);
    const idxRev = boardRows.findIndex((r) => r.restaurant_id === rRev.id);
    const idxHol = boardRows.findIndex((r) => r.restaurant_id === rHol.id);
    check(
      !boardRes.error &&
        Boolean(revInBoard) &&
        revInBoard.owner_reply_note.includes('backup cylinder') &&
        idxRev < idxHol &&
        (revInBoard.events || []).length >= 2,
      'Admin health board sorts REVIEW above GOOD and displays owner reply & warning timeline'
    );
  } finally {
    console.log('\n🧹 Cleaning up test fixtures...');
    if (createdOrderIds.length > 0) {
      await serviceClient.from('orders').delete().in('id', createdOrderIds);
    }
    if (createdRestIds.length > 0) {
      await serviceClient.from('restaurant_health_events').delete().in('restaurant_id', createdRestIds);
      await serviceClient.from('restaurant_health_snapshots').delete().in('restaurant_id', createdRestIds);
      await serviceClient.from('audit_logs').delete().in('target_id', createdRestIds);
      await serviceClient.from('restaurant_members').delete().in('restaurant_id', createdRestIds);
    }
    if (createdBranchIds.length > 0) {
      await serviceClient.from('restaurant_branches').delete().in('id', createdBranchIds);
    }
    if (createdRestIds.length > 0) {
      await serviceClient.from('restaurants').delete().in('id', createdRestIds);
    }
    for (const uid of createdUserIds) {
      await serviceClient.from('notification_deliveries').delete().eq('user_id', uid);
      await serviceClient.from('notifications').delete().eq('user_id', uid);
      await serviceClient.auth.admin.deleteUser(uid).catch(() => {});
    }
  }

  console.log(`\n===========================================================================`);
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  console.log(`===========================================================================\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('❌ Test crashed:', err);
  process.exit(1);
});
