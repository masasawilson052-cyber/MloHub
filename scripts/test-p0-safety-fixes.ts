/**
 * Prompt P0-1 Verification Script:
 *   1. Phone swap protection (save_restaurant_application_draft + submit_restaurant_application)
 *   2. Daily limits private (column-level SELECT on branch_menu_items + overrides view + staff RPC)
 *   3. Audited-only prices (REVOKE UPDATE on price_tzs + update_menu_item_base_price_secure + >50% guard)
 *
 * Strictly refuses the production Supabase URL (rrebkpeumvqffuwtqvje).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.toLowerCase().includes(PRODUCTION_REF)) {
  console.error(`PRODUCTION GUARD TRIGGERED: Refusing to run P0-1 test against production (${PRODUCTION_REF}).`);
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function createAuthedUser(label: string): Promise<{ id: string; email: string; client: SupabaseClient }> {
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `p01.${label}.${suffix}@mlohub.test`;
  const password = `P0Test!${crypto.randomBytes(8).toString('hex')}`;
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `P01 ${label}` },
  });
  if (error || !created.user) throw new Error(`createUser(${label}) failed: ${error?.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`signIn(${label}) failed: ${signInErr.message}`);

  return { id: created.user.id, email, client };
}

async function seedVerifiedOtp(phone: string, userId: string | null, minutesAgo = 1): Promise<string> {
  const id = `otp_p01_${crypto.randomBytes(6).toString('hex')}`;
  const ts = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const { error } = await admin.from('otp_challenges').insert({
    id,
    phone,
    otp_hash: crypto.randomBytes(32).toString('hex'),
    purpose: 'RESTAURANT_SIGNUP',
    attempts_count: 1,
    max_attempts: 5,
    is_verified: true,
    verified_at: ts,
    verified_by_user_id: userId,
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    created_at: ts,
  });
  if (error) throw new Error(`seedVerifiedOtp failed: ${error.message}`);
  return id;
}

async function main() {
  console.log(`\n🔐 Running Prompt P0-1 Safety Fixes Suite -> ${SUPABASE_URL}`);
  const createdUserIds: string[] = [];
  const createdOtpIds: string[] = [];
  let appId: string | null = null;
  let restId: string | null = null;
  let branchId: string | null = null;

  try {
    const applicant = await createAuthedUser('applicant');
    const otherUser = await createAuthedUser('other');
    const owner = await createAuthedUser('owner');
    const customer = await createAuthedUser('customer');
    createdUserIds.push(applicant.id, otherUser.id, owner.id, customer.id);

    // =========================================================================
    // TEST 1: Phone Swap Protection
    // =========================================================================
    console.log('\n[1/3] Testing Phone Swap Protection...');
    const phoneA = '+255755310001';
    const phoneB = '+255755310002';

    createdOtpIds.push(await seedVerifiedOtp(phoneA, applicant.id, 1));

    const { data: draft1, error: draft1Err } = await applicant.client.rpc('save_restaurant_application_draft', {
      p_application_id: null,
      p_fields: {
        owner_name: 'Asha Juma',
        owner_phone: phoneA,
        owner_email: applicant.email,
        business_name: 'Asha P01 Kitchen',
        business_type: 'MAMA_LISHE',
        cuisine_type: 'Swahili',
        service_offerings: ['DELIVERY', 'PICKUP'],
        landmark: 'Karibu na Sinza Mori',
        neighborhood: 'Sinza',
        latitude: -6.785,
        longitude: 39.225,
        current_step: 5,
      },
    });
    assert.ifError(draft1Err);
    assert.ok(draft1?.id, 'Draft should be created');
    appId = draft1.id;
    assert.ok(draft1.phone_verified_at, 'Phone A should be verified on initial draft');
    assert.equal(draft1.verified_phone, phoneA, 'verified_phone should equal Phone A');

    // Swap to unverified Phone B (even if another user verified Phone B or an expired OTP exists!)
    createdOtpIds.push(await seedVerifiedOtp(phoneB, otherUser.id, 1)); // different user
    createdOtpIds.push(await seedVerifiedOtp(phoneB, applicant.id, 45)); // >30 minutes old

    const { data: draftSwapped, error: swapErr } = await applicant.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: { owner_phone: phoneB },
    });
    assert.ifError(swapErr);
    assert.equal(draftSwapped.owner_phone, phoneB, 'owner_phone updated to Phone B');
    assert.equal(draftSwapped.phone_verified_at, null, 'phone_verified_at MUST reset to NULL on unverified swap');
    assert.equal(draftSwapped.verified_phone, null, 'verified_phone MUST reset to NULL on unverified swap');

    // Submitting with unverified Phone B MUST fail with clear EN/SW message
    const { error: submitBlockedErr } = await applicant.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    assert.ok(submitBlockedErr, 'submit_restaurant_application MUST refuse unverified swapped phone');
    assert.match(submitBlockedErr.message, /PHONE_NOT_VERIFIED/, 'Error code should be PHONE_NOT_VERIFIED');
    assert.match(submitBlockedErr.message, /Thibitisha namba yako ya simu/, 'Error should include Swahili message');

    // Verify Phone B for THIS SAME user within the last 30 minutes
    createdOtpIds.push(await seedVerifiedOtp(phoneB, applicant.id, 1));

    const { data: draftReverified, error: reverErr } = await applicant.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: { owner_phone: phoneB },
    });
    assert.ifError(reverErr);
    assert.ok(draftReverified.phone_verified_at, 'phone_verified_at should be restored after verifying Phone B');
    assert.equal(draftReverified.verified_phone, phoneB, 'verified_phone should equal Phone B');

    // Now submit MUST succeed
    const { data: submitOk, error: submitOkErr } = await applicant.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    assert.ifError(submitOkErr);
    assert.equal(submitOk?.success, true);
    assert.equal(submitOk?.status, 'SUBMITTED');
    console.log('  ✓ Phone swap clears verification, refuses submit (EN/SW), and allows submit once Phone B is verified for same user.');

    // =========================================================================
    // Seed Restaurant, Single Active Branch, Menu Item & Branch Override for Tests 2 & 3
    // =========================================================================
    restId = `rest_p01_${crypto.randomBytes(5).toString('hex')}`;
    const { error: restErr } = await admin.from('restaurants').insert({
      id: restId,
      owner_id: owner.id,
      name: 'P01 Safety Grill',
      slug: restId,
      cuisine: 'Swahili',
      address: 'Sinza, Dar es Salaam',
      neighborhood: 'Sinza',
      region_city: 'Dar es Salaam',
      is_active: true,
      is_published: true,
      is_open: true,
      verification_status: 'VERIFIED',
      launch_status: 'PUBLISHED',
    });
    assert.ifError(restErr);

    const { error: memErr } = await admin.from('restaurant_members').insert({
      user_id: owner.id,
      restaurant_id: restId,
      role: 'OWNER',
      permissions: ['ALL', 'MANAGE_MENU', 'VIEW_ORDERS'],
      is_primary_owner: true,
      is_active: true,
    });
    assert.ifError(memErr);

    const { data: br, error: brErr } = await admin
      .from('restaurant_branches')
      .insert({
        restaurant_id: restId,
        name: 'Sinza Main',
        address: 'Sinza, Dar es Salaam',
        region: 'Dar es Salaam',
        phone: '+255755310099',
        is_active: true,
        operational_mode: 'OPEN',
      })
      .select('id')
      .single();
    assert.ifError(brErr);
    branchId = br.id;

    const itemId = `item_p01_${crypto.randomBytes(5).toString('hex')}`;
    const { error: itemErr } = await admin.from('menu_items').insert({
      id: itemId,
      restaurant_id: restId,
      name_en: 'Pilau Nyama',
      name_sw: 'Pilau ya Nyama',
      price_tzs: 5000,
      is_available: true,
      is_archived: false,
    });
    assert.ifError(itemErr);

    const { error: bmiErr } = await admin.from('branch_menu_items').insert({
      branch_id: branchId,
      menu_item_id: itemId,
      price_tzs: 5000,
      is_available: true,
      stock_status: 'IN_STOCK',
      daily_limit: 7,
    });
    assert.ifError(bmiErr);

    // =========================================================================
    // TEST 2: Daily Limits Private
    // =========================================================================
    console.log('\n[2/3] Testing Daily Limits Privacy...');
    const { error: anonLimitErr } = await anon
      .from('branch_menu_items')
      .select('id, daily_limit')
      .eq('branch_id', branchId);
    assert.ok(anonLimitErr, 'anon selecting daily_limit MUST fail with permission error');
    assert.match(anonLimitErr.message, /permission denied/i);

    const { error: custLimitErr } = await customer.client
      .from('branch_menu_items')
      .select('id, daily_limit')
      .eq('branch_id', branchId);
    assert.ok(custLimitErr, 'customer selecting daily_limit MUST fail with permission error');
    assert.match(custLimitErr.message, /permission denied/i);

    // Explicit non-daily_limit column select works for anon & customer
    const publicCols =
      'id, branch_id, menu_item_id, price_tzs, is_available, stock_status, operational_status, unavailable_until, unavailable_reason, daypart_start, daypart_end, last_price_verified_at, last_availability_verified_at, updated_at';
    const { data: custBmi, error: custBmiErr } = await customer.client
      .from('branch_menu_items')
      .select(publicCols)
      .eq('branch_id', branchId);
    assert.ifError(custBmiErr);
    assert.equal(custBmi?.length, 1);

    // View branch_menu_item_overrides works for anon & customer and has no daily_limit
    const { data: viewRows, error: viewErr } = await anon
      .from('branch_menu_item_overrides')
      .select('*')
      .eq('branch_id', branchId);
    assert.ifError(viewErr);
    assert.equal(viewRows?.length, 1);
    assert.equal('daily_limit' in viewRows[0], false, 'branch_menu_item_overrides must not expose daily_limit');

    // Public availability RPC hides daily_limit & returns remaining_today=null when >3
    const { data: pubAvail, error: pubAvailErr } = await anon.rpc('get_today_item_availability_public', {
      p_branch_id: branchId,
    });
    assert.ifError(pubAvailErr);
    assert.equal(pubAvail?.[0]?.remaining_today ?? null, null);

    // Staff RPC works for OWNER and returns daily_limit = 7
    const { data: staffAvail, error: staffAvailErr } = await owner.client.rpc('get_today_item_availability', {
      p_branch_id: branchId,
    });
    assert.ifError(staffAvailErr);
    assert.equal(staffAvail?.[0]?.daily_limit, 7, 'Staff RPC must return daily_limit=7');
    console.log('  ✓ anon & customer blocked from selecting daily_limit; public view/menu & staff portions RPC both work.');

    // =========================================================================
    // TEST 3: Prices Only Through Audited Paths
    // =========================================================================
    console.log('\n[3/3] Testing Audited-Only Price Updates...');

    // Direct client UPDATE of menu_items.price_tzs MUST fail
    const { error: directItemPriceErr } = await owner.client
      .from('menu_items')
      .update({ price_tzs: 9999 })
      .eq('id', itemId);
    assert.ok(directItemPriceErr, 'Direct client UPDATE on menu_items.price_tzs MUST fail');
    assert.match(directItemPriceErr.message, /permission denied/i);

    // Direct client UPDATE of branch_menu_items.price_tzs MUST fail
    const { error: directBranchPriceErr } = await owner.client
      .from('branch_menu_items')
      .update({ price_tzs: 9999 })
      .eq('branch_id', branchId)
      .eq('menu_item_id', itemId);
    assert.ok(directBranchPriceErr, 'Direct client UPDATE on branch_menu_items.price_tzs MUST fail');
    assert.match(directBranchPriceErr.message, /permission denied/i);

    // Direct non-price UPDATE on menu_items MUST still succeed
    const { error: nonPriceErr } = await owner.client
      .from('menu_items')
      .update({ description_en: 'Updated spicy pilau' })
      .eq('id', itemId);
    assert.ifError(nonPriceErr);

    // Direct INSERT of a brand new dish with price_tzs MUST still succeed
    const newItemId = `item_p01_new_${crypto.randomBytes(4).toString('hex')}`;
    const { error: insertDishErr } = await owner.client.from('menu_items').insert({
      id: newItemId,
      restaurant_id: restId,
      name_en: 'Chipsi Mayai',
      name_sw: 'Chipsi Mayai',
      price_tzs: 4500,
      is_available: true,
      is_archived: false,
    });
    assert.ifError(insertDishErr);

    // Non-member calling RPC MUST get 403
    const { error: nonMemberErr } = await customer.client.rpc('update_menu_item_base_price_secure', {
      p_menu_item_id: itemId,
      p_price_tzs: 5500,
      p_confirm_large_change: false,
    });
    assert.ok(nonMemberErr, 'Customer calling update_menu_item_base_price_secure MUST get 403');
    assert.match(nonMemberErr.message, /403 Forbidden/i);

    // Normal price change (+20%: 5000 -> 6000) succeeds, syncs single branch, writes 1 audit row
    const { data: updNormal, error: updNormalErr } = await owner.client.rpc('update_menu_item_base_price_secure', {
      p_menu_item_id: itemId,
      p_price_tzs: 6000,
      p_confirm_large_change: false,
    });
    assert.ifError(updNormalErr);
    assert.equal(updNormal?.previous_price_tzs, 5000);
    assert.equal(updNormal?.price_tzs, 6000);
    assert.equal(updNormal?.synced_single_branch, true);

    const { data: syncedBmi } = await admin
      .from('branch_menu_items')
      .select('price_tzs')
      .eq('branch_id', branchId)
      .eq('menu_item_id', itemId)
      .single();
    assert.equal(syncedBmi?.price_tzs, 6000, 'Single-branch branch_menu_items.price_tzs must sync to 6000');

    const { data: audits1 } = await admin
      .from('menu_verifications')
      .select('*')
      .eq('menu_item_id', itemId)
      .eq('verification_type', 'PRICE');
    assert.equal(audits1?.length, 1, 'Exactly one PRICE audit row written');
    assert.equal(audits1?.[0]?.previous_value?.price_tzs, 5000);
    assert.equal(audits1?.[0]?.verified_value?.price_tzs, 6000);
    assert.equal(audits1?.[0]?.verified_by, owner.id);

    // >50% change without confirmation (6000 -> 50000) MUST be refused
    const { error: largeRefusedErr } = await owner.client.rpc('update_menu_item_base_price_secure', {
      p_menu_item_id: itemId,
      p_price_tzs: 50000,
      p_confirm_large_change: false,
    });
    assert.ok(largeRefusedErr, '>50% change without p_confirm_large_change MUST be refused');
    assert.match(largeRefusedErr.message, /LARGE_PRICE_CHANGE_CONFIRMATION_REQUIRED/);

    // >50% change WITH confirmation succeeds and writes 2nd audit row
    const { data: largeOk, error: largeOkErr } = await owner.client.rpc('update_menu_item_base_price_secure', {
      p_menu_item_id: itemId,
      p_price_tzs: 50000,
      p_confirm_large_change: true,
    });
    assert.ifError(largeOkErr);
    assert.equal(largeOk?.price_tzs, 50000);

    const { data: audits2 } = await admin
      .from('menu_verifications')
      .select('*')
      .eq('menu_item_id', itemId)
      .eq('verification_type', 'PRICE');
    assert.equal(audits2?.length, 2, 'Second PRICE audit row written after confirmed large change');
    console.log('  ✓ Direct price UPDATE blocked on menu_items & branch_menu_items; audited RPC syncs branch, audits, and enforces >50% guard.');

    console.log('\n✅ ALL PROMPT P0-1 SAFETY TESTS PASSED!\n');
  } finally {
    if (appId) await admin.from('restaurant_applications').delete().eq('id', appId);
    if (restId) await admin.from('restaurants').delete().eq('id', restId);
    if (createdOtpIds.length > 0) await admin.from('otp_challenges').delete().in('id', createdOtpIds);
    for (const uid of createdUserIds) {
      await admin.auth.admin.deleteUser(uid).catch(() => undefined);
    }
  }
}

main().catch((err) => {
  console.error('❌ P0-1 safety test FAILED:', err);
  process.exit(1);
});
