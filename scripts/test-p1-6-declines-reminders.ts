/**
 * Staging verification script for Prompt P1-6 (Decline codes, reminders, quick replies).
 * STRICTLY REFUSES production (rrebkpeumvqffuwtqvje).
 */
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_REF)) {
  console.error(`PRODUCTION GUARD TRIGGERED: Refusing to run against ${PROD_REF}.`);
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let passed = 0;
let failed = 0;
function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  console.log(`\n=== Prompt P1-6 Staging Verification (${SUPABASE_URL}) ===`);

  const suffix = String(Date.now()).slice(-6);
  const custEmail = `p16_cust_${suffix}@mlohub.demo`;
  const ownerEmail = `p16_owner_${suffix}@mlohub.demo`;
  const pwd = `P16Test!${suffix}`;
  const createdUsers: string[] = [];
  const createdOrderIds: string[] = [];

  try {
    // 1. Seed temporary customer & restaurant owner for isolated test
    const { data: cAuth } = await admin.auth.admin.createUser({
      email: custEmail,
      password: pwd,
      email_confirm: true,
      user_metadata: { full_name: 'P16 Customer', account_type: 'CUSTOMER', language: 'sw' },
    });
    const custId = cAuth.user!.id;
    createdUsers.push(custId);

    const { data: oAuth } = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pwd,
      email_confirm: true,
      user_metadata: { full_name: 'P16 Owner', account_type: 'RESTAURANT', language: 'en' },
    });
    const ownerId = oAuth.user!.id;
    createdUsers.push(ownerId);

    // Attach owner temporarily as MANAGER of demo_rest_sinza
    const { data: branch } = await admin
      .from('restaurant_branches')
      .select('id, restaurant_id')
      .eq('restaurant_id', 'demo_rest_sinza')
      .eq('is_active', true)
      .limit(1)
      .single();

    await admin.from('restaurant_members').upsert(
      { restaurant_id: 'demo_rest_sinza', user_id: ownerId, role: 'MANAGER', is_active: true },
      { onConflict: 'restaurant_id,user_id' }
    );

    const custClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await custClient.auth.signInWithPassword({ email: custEmail, password: pwd });

    const ownerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await ownerClient.auth.signInWithPassword({ email: ownerEmail, password: pwd });

    // 2. Test coded decline: missing code refused; OTHER without note refused; ITEM_SOLD_OUT succeeds + enqueues Swahili ORDER_REJECTED
    const declineOrderId = `ord_p16_dec_${suffix}`;
    createdOrderIds.push(declineOrderId);
    const { error: insErr1 } = await admin.from('orders').insert({
      id: declineOrderId,
      order_number: `P16D${suffix}`,
      user_id: custId,
      restaurant_id: 'demo_rest_sinza',
      branch_id: branch?.id || null,
      status: 'PENDING',
      dining_option: 'Takeaway',
      subtotal_tzs: 8000,
      delivery_fee_tzs: 0,
      service_fee_tzs: 500,
      total_tzs: 8500,
      payment_status: 'PENDING',
      created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    });
    assert(!insErr1, 'Seeded PENDING order for decline test', insErr1?.message);

    const { error: noCodeErr } = await ownerClient.rpc('transition_restaurant_order', {
      p_order_id: declineOrderId,
      p_next_status: 'CANCELLED',
      p_cancellation_reason: 'No code',
    });
    assert(Boolean(noCodeErr), 'Reject without cancellation_reason_code is refused');

    const { error: otherNoNoteErr } = await ownerClient.rpc('transition_restaurant_order', {
      p_order_id: declineOrderId,
      p_next_status: 'CANCELLED',
      p_cancellation_reason: '',
      p_cancellation_reason_code: 'OTHER',
    });
    assert(Boolean(otherNoNoteErr), 'Reject with OTHER and empty note is refused');

    const { data: decRes, error: decErr } = await ownerClient.rpc('transition_restaurant_order', {
      p_order_id: declineOrderId,
      p_next_status: 'CANCELLED',
      p_cancellation_reason: 'Dish sold out',
      p_cancellation_reason_code: 'ITEM_SOLD_OUT',
    });
    assert(!decErr && (decRes as any)?.cancellation_reason_code === 'ITEM_SOLD_OUT', 'Reject with ITEM_SOLD_OUT succeeds', decErr?.message);

    const { data: outboxRow } = await admin
      .from('notification_event_outbox')
      .select('event_type, payload')
      .eq('idempotency_key', `order_rejected:${declineOrderId}`)
      .maybeSingle();
    assert(
      outboxRow?.event_type === 'ORDER_REJECTED' && String((outboxRow?.payload as any)?.body || '').includes('chakula kimeisha'),
      'ORDER_REJECTED outbox notification uses coded Swahili reason (chakula kimeisha)',
      JSON.stringify(outboxRow)
    );

    // 3. Test remind_restaurant_secure: 1st succeeds, immediate 2nd refused (cooldown), 4th refused (max 3), quick reply works
    const remindOrderId = `ord_p16_rem_${suffix}`;
    createdOrderIds.push(remindOrderId);
    const { error: insErr2 } = await admin.from('orders').insert({
      id: remindOrderId,
      order_number: `P16R${suffix}`,
      user_id: custId,
      restaurant_id: 'demo_rest_sinza',
      branch_id: branch?.id || null,
      status: 'PENDING',
      dining_option: 'Takeaway',
      subtotal_tzs: 8000,
      delivery_fee_tzs: 0,
      service_fee_tzs: 500,
      total_tzs: 8500,
      payment_status: 'SUCCESS',
      created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    });
    assert(!insErr2, 'Seeded waiting order (>5 min) for reminder test', insErr2?.message);

    const { data: r1, error: r1Err } = await custClient.rpc('remind_restaurant_secure', {
      p_order_id: remindOrderId,
    });
    assert(!r1Err && (r1 as any)?.reminder_count === 1, '1st reminder succeeds (count = 1)', r1Err?.message);

    const { error: cooldownErr } = await custClient.rpc('remind_restaurant_secure', {
      p_order_id: remindOrderId,
    });
    assert(Boolean(cooldownErr && /REMIND_COOLDOWN/i.test(cooldownErr.message)), 'Reminder within 5 minutes is refused (REMIND_COOLDOWN)');

    // Age previous reminder > 5 min to test 2nd, 3rd, and 4th limit
    await admin
      .from('order_reminders')
      .update({ created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString() })
      .eq('order_id', remindOrderId);
    const { data: r2, error: r2Err } = await custClient.rpc('remind_restaurant_secure', { p_order_id: remindOrderId });
    assert(!r2Err && (r2 as any)?.reminder_count === 2, '2nd reminder succeeds after cooldown', r2Err?.message);

    await admin
      .from('order_reminders')
      .update({ created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString() })
      .eq('order_id', remindOrderId);
    const { data: r3, error: r3Err } = await custClient.rpc('remind_restaurant_secure', { p_order_id: remindOrderId });
    assert(!r3Err && (r3 as any)?.reminder_count === 3, '3rd reminder succeeds after cooldown', r3Err?.message);

    await admin
      .from('order_reminders')
      .update({ created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString() })
      .eq('order_id', remindOrderId);
    const { error: r4Err } = await custClient.rpc('remind_restaurant_secure', { p_order_id: remindOrderId });
    assert(Boolean(r4Err && /REMIND_LIMIT_REACHED/i.test(r4Err.message)), '4th reminder is refused (REMIND_LIMIT_REACHED)');

    // Verify orders.reminder_count = 3 for kitchen ticket badge
    const { data: ordCheck } = await admin.from('orders').select('reminder_count').eq('id', remindOrderId).single();
    assert(ordCheck?.reminder_count === 3, 'orders.reminder_count persisted as 3 for kitchen ticket badge');

    // Quick reply from restaurant staff
    const { data: repRes, error: repErr } = await ownerClient.rpc('reply_to_order_reminder_secure', {
      p_order_id: remindOrderId,
      p_reply_code: 'COOKING_5_MIN',
    });
    assert(!repErr && (repRes as any)?.reply_code === 'COOKING_5_MIN', 'Restaurant quick reply COOKING_5_MIN succeeds', repErr?.message);

    const { data: replyNotif } = await admin
      .from('notification_event_outbox')
      .select('event_type, payload')
      .eq('aggregate_id', remindOrderId)
      .eq('event_type', 'ORDER_REMINDER_REPLY')
      .limit(1)
      .maybeSingle();
    assert(
      (replyNotif?.payload as any)?.body === 'Inapikwa, kama dakika 5',
      'Customer receives quick reply notification in Swahili ("Inapikwa, kama dakika 5")',
      JSON.stringify(replyNotif)
    );
  } finally {
    for (const oid of createdOrderIds) {
      await admin.from('order_reminders').delete().eq('order_id', oid);
      await admin.from('orders').delete().eq('id', oid);
    }
    for (const uid of createdUsers) {
      await admin.from('restaurant_members').delete().eq('user_id', uid);
      try { await admin.auth.admin.deleteUser(uid); } catch {}
    }
  }

  console.log(`\n=== P1-6 Staging Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
