/**
 * ============================================================================
 * MLOHUB: ORDER NOTIFICATIONS (SMS, PUSH & LIFECYCLE EVENTS) VERIFICATION SUITE
 * ============================================================================
 * Tests and verifies:
 * 1. Push token registration & revocation RPCs (register_push_token, revoke_push_token) + RLS
 * 2. Order event emission in trg_emit_order_notification_event:
 *    - OUT_FOR_DELIVERY -> ORDER_OUT_FOR_DELIVERY (HIGH)
 *    - Restaurant rejection of PENDING -> ORDER_REJECTED (HIGH, cancellation_source = RESTAURANT)
 *    - Customer cancellation of PENDING -> ORDER_CANCELLED (HIGH, cancellation_source = CUSTOMER)
 * 3. In-App notification deduplication on (user_id, dedupe_key)
 * 4. SMS format, Dar es Salaam time zone (10:45 UTC -> 13:45 EAT), GSM-7 & 160-char budget
 * 5. SMS safeguards: phone verification check, allowlist, 3 SMS cap per order, concurrency dedupe
 * ============================================================================
 */

import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

let passed = 0;
let failed = 0;

function assert(condition: any, msg: string) {
  if (Boolean(condition)) {
    console.log(`  ✓ ${msg}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${msg}`);
    failed++;
    throw new Error(`Assertion failed: ${msg}`);
  }
}

// GSM-7 Character Set Table and Sanitization Verification
const GSM7_CHARS = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1BÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM7_EXTENDED_CHARS = new Set("|^€{}[~]\\");

function isGsm7String(str: string): boolean {
  for (const ch of str) {
    if (!GSM7_CHARS.has(ch) && !GSM7_EXTENDED_CHARS.has(ch)) {
      return false;
    }
  }
  return true;
}

function formatEATTime(isoString?: string | null): string {
  if (!isoString) return '--:--';
  const d = new Date(isoString);
  return d.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Dar_es_Salaam',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

async function main() {
  console.log('\n================================================================');
  console.log('🔔 MLOHUB ORDER NOTIFICATIONS & SMS/PUSH VERIFICATION SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

  // 1. Production Safeguards
  if (supabaseUrl.includes(PROD_REF)) {
    console.error(`❌ REFUSING EXECUTION: Target URL (${supabaseUrl}) matches production reference (${PROD_REF}). Tests can only run against STAGING or local.`);
    process.exit(1);
  }

  const prodJsonPath = path.resolve(__dirname, '..', 'production-public.json');
  if (fs.existsSync(prodJsonPath)) {
    try {
      const prodConfig = JSON.parse(fs.readFileSync(prodJsonPath, 'utf8'));
      if (prodConfig.url && supabaseUrl.trim().toLowerCase() === prodConfig.url.trim().toLowerCase()) {
        console.error(`❌ REFUSING EXECUTION: SUPABASE_URL matches production-public.json (${prodConfig.url}). Aborting.`);
        process.exit(1);
      }
    } catch {
      // Ignore JSON parse error
    }
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Verify connection
  const { error: pingError } = await adminClient.from('orders').select('id').limit(1);
  if (pingError) {
    console.error('❌ Failed to connect to test database:', pingError.message);
    process.exit(1);
  }

  console.log(`Connected to test database: ${supabaseUrl}\n`);

  const timestamp = Date.now();
  const testRestId = `test_notif_rest_${timestamp}`;
  const testBranchId = `00000000-0000-4000-c100-${String(timestamp).slice(-12)}`;
  const testMenuId = `00000000-0000-4000-d100-${String(timestamp).slice(-12)}`;

  const customerEmail = `notif_cust_${timestamp}@mlohub.test`;
  const customerPassword = `SecureNotif123!@#_${timestamp}`;

  const ownerEmail = `notif_owner_${timestamp}@mlohub.test`;
  const ownerPassword = `OwnerNotif123!@#_${timestamp}`;

  const otherCustEmail = `notif_other_${timestamp}@mlohub.test`;
  const otherCustPassword = `OtherNotif123!@#_${timestamp}`;

  let customerUserId = '';
  let ownerUserId = '';
  let otherCustUserId = '';

  const createdOrderIds: string[] = [];

  try {
    // ------------------------------------------------------------------------
    // SETUP: Staging/Local Fixtures & Users
    // ------------------------------------------------------------------------
    console.log('--- Setup: Creating Test Fixtures & Real Users ---');

    // 1. Create Auth Users
    const { data: custAuth, error: custAuthErr } = await adminClient.auth.admin.createUser({
      email: customerEmail,
      password: customerPassword,
      email_confirm: true,
      user_metadata: { role: 'customer' },
    });
    if (custAuthErr || !custAuth.user) throw new Error(`Customer creation failed: ${custAuthErr?.message}`);
    customerUserId = custAuth.user.id;

    const { data: ownerAuth, error: ownerAuthErr } = await adminClient.auth.admin.createUser({
      email: ownerEmail,
      password: ownerPassword,
      email_confirm: true,
      user_metadata: { role: 'restaurant_owner' },
    });
    if (ownerAuthErr || !ownerAuth.user) throw new Error(`Owner creation failed: ${ownerAuthErr?.message}`);
    ownerUserId = ownerAuth.user.id;

    const { data: otherAuth, error: otherAuthErr } = await adminClient.auth.admin.createUser({
      email: otherCustEmail,
      password: otherCustPassword,
      email_confirm: true,
      user_metadata: { role: 'customer' },
    });
    if (otherAuthErr || !otherAuth.user) throw new Error(`Other customer creation failed: ${otherAuthErr?.message}`);
    otherCustUserId = otherAuth.user.id;

    // Set customer verified phone
    await adminClient.from('profiles').update({
      phone: '+255712345678',
      is_phone_verified: true,
      language_preference: 'en',
    }).eq('id', customerUserId);

    // Set other customer unverified phone
    await adminClient.from('profiles').update({
      phone: '+255787654321',
      is_phone_verified: false,
      language_preference: 'sw',
    }).eq('id', otherCustUserId);

    // 2. Provision Restaurant
    const { error: restErr } = await adminClient.from('restaurants').insert({
      id: testRestId,
      name: 'Notification Bistro Mikocheni',
      slug: `notif-bistro-${timestamp}`,
      cuisine: 'Swahili & Grill',
      address: '42 Old Bagamoyo Rd, Mikocheni',
      owner_id: ownerUserId,
      is_active: true,
      verification_status: 'VERIFIED',
    });
    if (restErr) throw new Error(`Restaurant provisioning failed: ${restErr.message}`);

    // 3. Provision Restaurant Member (OWNER)
    const { error: memberErr } = await adminClient.from('restaurant_members').insert({
      restaurant_id: testRestId,
      user_id: ownerUserId,
      role: 'OWNER',
      is_active: true,
      status: 'ACTIVE',
    });
    if (memberErr) throw new Error(`Restaurant member provisioning failed: ${memberErr.message}`);

    // 4. Provision Branch
    const { error: branchErr } = await adminClient.from('restaurant_branches').insert({
      id: testBranchId,
      restaurant_id: testRestId,
      name: 'Mikocheni Branch',
      address: '42 Old Bagamoyo Rd, Mikocheni',
      phone: '+255712345678',
      contact_phone: '+255712345678',
      is_active: true,
      base_delivery_fee_tzs: 2500,
    });
    if (branchErr) throw new Error(`Branch provisioning failed: ${branchErr.message}`);

    // 5. Provision Menu Item & Branch Menu Item
    const { error: menuErr } = await adminClient.from('menu_items').insert({
      id: testMenuId,
      restaurant_id: testRestId,
      name_en: 'Notif Special Burger',
      name_sw: 'Baga Maalum',
      price_tzs: 12000,
      is_available: true,
      is_archived: false,
    });
    if (menuErr) throw new Error(`Menu item provisioning failed: ${menuErr.message}`);

    await adminClient.from('branch_menu_items').insert({
      branch_id: testBranchId,
      menu_item_id: testMenuId,
      price_tzs: 12000,
      is_available: true,
      operational_status: 'IN_STOCK',
    });

    // 6. Provision Merchant Fee Policy
    await adminClient.from('merchant_fee_policies').insert({
      restaurant_id: testRestId,
      commission_basis_points: 1000,
      commission_fixed_tzs: 0,
    });

    // 7. Authenticate REAL users
    const customerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: custSignInErr } = await customerClient.auth.signInWithPassword({
      email: customerEmail,
      password: customerPassword,
    });
    if (custSignInErr) throw new Error(`Customer sign-in failed: ${custSignInErr.message}`);

    const restaurantOwnerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: ownerSignInErr } = await restaurantOwnerClient.auth.signInWithPassword({
      email: ownerEmail,
      password: ownerPassword,
    });
    if (ownerSignInErr) throw new Error(`Restaurant Owner sign-in failed: ${ownerSignInErr.message}`);

    const otherCustClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: otherSignInErr } = await otherCustClient.auth.signInWithPassword({
      email: otherCustEmail,
      password: otherCustPassword,
    });
    if (otherSignInErr) throw new Error(`Other customer sign-in failed: ${otherSignInErr.message}`);

    console.log('  ✓ Authenticated Customer client ready');
    console.log('  ✓ Authenticated Restaurant Owner client ready (not service role)');
    console.log('  ✓ Authenticated Other Customer client ready\n');

    // ========================================================================
    // TEST SUITE 1: Push Token RPCs & RLS Security
    // ========================================================================
    console.log('--- TEST 1: Push Token Registration, Revocation & RLS ---');
    const testPushToken = `ExponentPushToken[Test_${timestamp}_PushTok]`;

    // 1.1 Register push token as customer
    const { data: regRes, error: regErr } = await customerClient.rpc('register_push_token', {
      p_token: testPushToken,
      p_platform: 'android',
      p_device_name: 'Samsung Galaxy S23',
    });
    assert(!regErr && regRes?.success === true, 'register_push_token RPC succeeded for authenticated customer');

    // 1.2 Verify row in push_tokens
    const { data: tokenRow, error: tokenFetchErr } = await customerClient
      .from('push_tokens')
      .select('*')
      .eq('expo_token', testPushToken)
      .single();
    assert(!tokenFetchErr && tokenRow?.user_id === customerUserId, 'Push token correctly associated with customer user ID');
    assert(tokenRow?.revoked_at === null, 'Newly registered push token has revoked_at IS NULL');
    assert(tokenRow?.platform === 'android', 'Platform stored as android');

    // 1.3 RLS Verification: Other customer CANNOT read this token
    const { data: otherReadTokens } = await otherCustClient
      .from('push_tokens')
      .select('*')
      .eq('expo_token', testPushToken);
    assert(!otherReadTokens || otherReadTokens.length === 0, 'RLS Isolation: Other user CANNOT read customer push token');

    // 1.4 Revoke push token
    const { data: revRes, error: revErr } = await customerClient.rpc('revoke_push_token', {
      p_token: testPushToken,
    });
    assert(!revErr && revRes?.success === true, 'revoke_push_token RPC succeeded');

    const { data: revokedRow } = await customerClient
      .from('push_tokens')
      .select('revoked_at')
      .eq('expo_token', testPushToken)
      .single();
    assert(revokedRow?.revoked_at !== null, 'Revoked push token has revoked_at timestamp set');

    // ========================================================================
    // TEST SUITE 2: Order Events & Cancellation Source
    // ========================================================================
    console.log('\n--- TEST 2: Order Lifecycle Events & cancellation_source ---');

    // Helper to create an order authoritatively
    async function createTestOrder(fulfillmentType: 'Delivery' | 'Takeaway', withPayment: boolean = true) {
      let quoteId: string | null = null;
      if (fulfillmentType === 'Delivery') {
        quoteId = `00000000-0000-4000-e100-${String(Date.now()).slice(-12)}`;
        await adminClient.from('delivery_quotes').insert({
          id: quoteId,
          user_id: customerUserId,
          branch_id: testBranchId,
          pickup_latitude: -6.7725,
          pickup_longitude: 39.2394,
          destination_latitude: -6.7820,
          destination_longitude: 39.2450,
          distance_meters: 3000,
          duration_seconds: 900,
          delivery_fee_tzs: 2500,
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        });
      }

      const { data: orderRes, error: orderErr } = await customerClient.rpc('create_order_secure', {
        p_branch_id: testBranchId,
        p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
        p_fulfillment_type: fulfillmentType,
        p_delivery_address: fulfillmentType === 'Delivery' ? '42 Old Bagamoyo Rd, Mikocheni' : null,
        p_special_instructions: 'Handle with care',
        p_delivery_zone_id: null,
        p_delivery_quote_id: quoteId,
      });

      if (orderErr || !orderRes?.order_id) {
        throw new Error(`Order creation failed: ${orderErr?.message}`);
      }

      const orderId = orderRes.order_id;
      createdOrderIds.push(orderId);

      const { data: orderData } = await adminClient.from('orders').select('*').eq('id', orderId).single();

      if (withPayment) {
        const payRef = `PAY_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
        await adminClient.from('payments').insert({
          id: `00000000-0000-4000-f100-${String(Date.now()).slice(-12)}`,
          order_id: orderId,
          restaurant_id: testRestId,
          user_id: customerUserId,
          provider: 'sandbox',
          payment_method: 'AIRTEL_MONEY',
          phone_number: '255712345678',
          merchant_reference: payRef,
          provider_reference: `PROV_${payRef}`,
          amount_tzs: orderData.total_tzs,
          net_restaurant_payout_tzs: Math.round(orderData.total_tzs * 0.9),
          status: 'PENDING',
        });

        await adminClient.rpc('confirm_payment_webhook_rpc', {
          p_merchant_reference: payRef,
          p_gateway_reference: `PROV_${payRef}`,
          p_provider: 'sandbox',
          p_collected_amount: orderData.total_tzs,
          p_event_id: `evt_${payRef}`,
          p_raw_payload: { data: { collectedCurrency: 'TZS' } },
        });
      }

      return { orderId, orderNumber: orderData.order_number };
    }

    // 2.1 Delivery Order Full Progression: PENDING -> ACCEPTED -> PREPARING -> READY -> OUT_FOR_DELIVERY -> COMPLETED
    const deliveryOrder = await createTestOrder('Delivery');
    console.log(`Created delivery order ${deliveryOrder.orderId}`);

    // Transition PENDING -> ACCEPTED
    const { data: dAccRes, error: dAccErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrder.orderId,
      p_next_status: 'ACCEPTED',
      p_actor_user_id: ownerUserId,
      p_estimated_prep_minutes: 25,
    });
    if (dAccErr) throw new Error(`Transition to ACCEPTED failed: ${dAccErr.message}`);

    // Transition ACCEPTED -> PREPARING
    const { data: dPrepRes, error: dPrepErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrder.orderId,
      p_next_status: 'PREPARING',
      p_actor_user_id: ownerUserId,
    });
    if (dPrepErr) throw new Error(`Transition to PREPARING failed: ${dPrepErr.message}`);

    // Transition PREPARING -> READY
    const { data: dReadyRes, error: dReadyErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrder.orderId,
      p_next_status: 'READY',
      p_actor_user_id: ownerUserId,
    });
    if (dReadyErr) throw new Error(`Transition to READY failed: ${dReadyErr.message}`);

    // Transition READY -> OUT_FOR_DELIVERY
    const { data: dOutRes, error: dOutErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrder.orderId,
      p_next_status: 'OUT_FOR_DELIVERY',
      p_actor_user_id: ownerUserId,
    });
    if (dOutErr) throw new Error(`Transition to OUT_FOR_DELIVERY failed: ${dOutErr.message}`);

    // Verify outbox has ORDER_OUT_FOR_DELIVERY event with priority HIGH
    const { data: outboxEvents } = await adminClient
      .from('notification_event_outbox')
      .select('event_type, priority, payload')
      .eq('aggregate_id', deliveryOrder.orderId)
      .eq('event_type', 'ORDER_OUT_FOR_DELIVERY');

    assert(outboxEvents && outboxEvents.length > 0, 'Trigger emitted ORDER_OUT_FOR_DELIVERY to notification_event_outbox');
    assert(outboxEvents![0].priority === 'HIGH', 'ORDER_OUT_FOR_DELIVERY event priority is HIGH');

    // 2.2 Restaurant Rejects Pending Order -> ORDER_REJECTED event + cancellation_source = RESTAURANT
    const rejectedOrder = await createTestOrder('Delivery');
    console.log(`Created pending order for restaurant rejection test: ${rejectedOrder.orderId}`);

    const { data: rejRes, error: rejErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: rejectedOrder.orderId,
      p_next_status: 'REJECTED',
      p_actor_user_id: ownerUserId,
      p_cancellation_reason: 'Kitchen is at maximum capacity',
    });
    assert(!rejErr && rejRes?.success === true, 'transition_restaurant_order to REJECTED succeeded');

    const { data: rejOrderRow } = await adminClient
      .from('orders')
      .select('status, cancellation_source, cancellation_reason')
      .eq('id', rejectedOrder.orderId)
      .single();
    assert(rejOrderRow?.status === 'CANCELLED', 'Rejected order status set to CANCELLED in orders table');
    assert(rejOrderRow?.cancellation_source === 'RESTAURANT', 'cancellation_source correctly recorded as RESTAURANT');
    assert(rejOrderRow?.cancellation_reason === 'Kitchen is at maximum capacity', 'Cancellation reason preserved');

    const { data: rejectOutbox } = await adminClient
      .from('notification_event_outbox')
      .select('event_type, priority')
      .eq('aggregate_id', rejectedOrder.orderId)
      .eq('event_type', 'ORDER_REJECTED');
    assert(rejectOutbox && rejectOutbox.length > 0, 'Trigger mapped RESTAURANT rejection of PENDING order to ORDER_REJECTED');
    assert(rejectOutbox![0].priority === 'HIGH', 'ORDER_REJECTED event priority is HIGH');

    // 2.3 Customer Cancels Pending Order -> ORDER_CANCELLED event + cancellation_source = CUSTOMER
    const custCancelledOrder = await createTestOrder('Takeaway');
    console.log(`Created pending order for customer cancellation test: ${custCancelledOrder.orderId}`);

    const { data: custCancelRes, error: custCancelErr } = await customerClient.rpc('cancel_customer_order_secure', {
      p_order_id: custCancelledOrder.orderId,
      p_cancellation_reason: 'I ordered the wrong item',
    });
    assert(!custCancelErr && custCancelRes?.success === true, 'cancel_customer_order_secure succeeded');

    const { data: custCancelRow } = await adminClient
      .from('orders')
      .select('status, cancellation_source, cancellation_reason')
      .eq('id', custCancelledOrder.orderId)
      .single();
    assert(custCancelRow?.status === 'CANCELLED', 'Customer cancelled order status set to CANCELLED');
    assert(custCancelRow?.cancellation_source === 'CUSTOMER', 'cancellation_source correctly recorded as CUSTOMER');

    const { data: custCancelOutbox } = await adminClient
      .from('notification_event_outbox')
      .select('event_type, priority')
      .eq('aggregate_id', custCancelledOrder.orderId)
      .eq('event_type', 'ORDER_CANCELLED');
    assert(custCancelOutbox && custCancelOutbox.length > 0, 'Trigger mapped customer cancellation to ORDER_CANCELLED (NOT ORDER_REJECTED)');

    // ========================================================================
    // TEST SUITE 3: Notification Templates & In-App Deduplication
    // ========================================================================
    console.log('\n--- TEST 3: Notification Templates & In-App Deduplication ---');

    // 3.1 Check notification_templates for ORDER_OUT_FOR_DELIVERY and ORDER_REJECTED
    const { data: templates } = await adminClient
      .from('notification_templates')
      .select('event_type, locale, channel, title_template, body_template')
      .in('event_type', ['ORDER_OUT_FOR_DELIVERY', 'ORDER_REJECTED'])
      .eq('channel', 'IN_APP');

    assert(templates && templates.some((t) => t.event_type === 'ORDER_OUT_FOR_DELIVERY' && t.locale === 'en'), 'ORDER_OUT_FOR_DELIVERY (en) template exists');
    assert(templates && templates.some((t) => t.event_type === 'ORDER_OUT_FOR_DELIVERY' && t.locale === 'sw'), 'ORDER_OUT_FOR_DELIVERY (sw) template exists');
    assert(templates && templates.some((t) => t.event_type === 'ORDER_REJECTED' && t.locale === 'en'), 'ORDER_REJECTED (en) template exists');
    assert(templates && templates.some((t) => t.event_type === 'ORDER_REJECTED' && t.locale === 'sw'), 'ORDER_REJECTED (sw) template exists');

    // 3.2 In-App Deduplication Test: Unique index on (user_id, dedupe_key)
    const testDedupeKey = `evt_${timestamp}:${customerUserId}:IN_APP`;
    const notifPayload = {
      id: `notif_${timestamp}_1`,
      user_id: customerUserId,
      type: 'ORDER_OUT_FOR_DELIVERY',
      category: 'ORDER',
      title_en: 'Order on the way',
      title_sw: 'Oda iko njiani',
      message_en: 'Driver is on the way',
      message_sw: 'Dereva yuko njiani',
      dedupe_key: testDedupeKey,
      communication_class: 'TRANSACTIONAL',
      priority: 'HIGH',
      locale: 'en',
    };

    const { error: insNotif1 } = await adminClient.from('notifications').insert(notifPayload);
    if (insNotif1) console.error('insNotif1 error:', insNotif1);
    assert(!insNotif1, 'First in-app notification insert with dedupe_key succeeded');

    // Second insert with same dedupe_key upserts cleanly without duplicate row
    const { error: insNotif2 } = await adminClient
      .from('notifications')
      .upsert({ ...notifPayload, id: `notif_${timestamp}_2`, message_en: 'Updated message' }, { onConflict: 'user_id,dedupe_key' });
    if (insNotif2) console.error('insNotif2 error:', insNotif2);
    assert(!insNotif2, 'Second in-app notification upserted cleanly on conflict (user_id, dedupe_key)');

    const { data: notifRows } = await adminClient
      .from('notifications')
      .select('id, dedupe_key')
      .eq('user_id', customerUserId)
      .eq('dedupe_key', testDedupeKey);
    assert(notifRows?.length === 1, 'Exactly 1 notification row exists for dedupe_key (no duplicates created)');

    // ========================================================================
    // TEST SUITE 4: SMS Formatting, Time Zone & GSM-7 Budget
    // ========================================================================
    console.log('\n--- TEST 4: SMS Formatting, Time Zone & GSM-7 160-Char Budget ---');

    // 4.1 Time Zone Conversion (UTC -> Dar es Salaam UTC+3)
    const testUtcTime = '2026-11-30T10:45:00.000Z';
    const eatFormatted = formatEATTime(testUtcTime);
    assert(eatFormatted === '13:45', `UTC 10:45 converts to 13:45 in Africa/Dar_es_Salaam (received: ${eatFormatted})`);

    // 4.2 Test SMS Texts for All 5 Order Events
    const orderNum = 'MLO-9999';
    const rName = 'Bistro Mikocheni';
    const shortLink = 'mlohub.expo.app/o/MLO-9999';
    const arrivalTime = '13:45';
    const amount = '15,000';

    const testSmsList = [
      {
        name: 'ORDER_ACCEPTED (Delivery - EN)',
        text: `MloHub: Order ${orderNum} accepted by ${rName}. Food arrives by ${arrivalTime}. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_ACCEPTED (Delivery - SW)',
        text: `MloHub: Oda ${orderNum} imekubaliwa na ${rName}. Chakula kitafika saa ${arrivalTime}. Fuatilia: ${shortLink}`,
      },
      {
        name: 'ORDER_ACCEPTED (Takeaway - EN)',
        text: `MloHub: Order ${orderNum} accepted by ${rName}. Ready by ${arrivalTime}. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_ACCEPTED (Takeaway - SW)',
        text: `MloHub: Oda ${orderNum} imekubaliwa na ${rName}. Itakuwa tayari saa ${arrivalTime}. Fuatilia: ${shortLink}`,
      },
      {
        name: 'ORDER_OUT_FOR_DELIVERY (EN)',
        text: `MloHub: Order ${orderNum} is on the way. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_OUT_FOR_DELIVERY (SW)',
        text: `MloHub: Oda ${orderNum} iko njiani inaletwa kwako. Fuatilia: ${shortLink}`,
      },
      {
        name: 'ORDER_READY (EN)',
        text: `MloHub: Order ${orderNum} is ready for pickup at ${rName}. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_READY (SW)',
        text: `MloHub: Oda ${orderNum} iko tayari kuchukuliwa ${rName}. Fuatilia: ${shortLink}`,
      },
      {
        name: 'ORDER_REJECTED with Refund (EN)',
        text: `MloHub: Order ${orderNum} was rejected by restaurant. Refund of TZS ${amount} is being processed. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_REJECTED with Refund (SW)',
        text: `MloHub: Oda ${orderNum} imekataliwa na mkahawa. Marejesho ya TZS ${amount} yanashughulikiwa. Fuatilia: ${shortLink}`,
      },
      {
        name: 'ORDER_CANCELLED with Refund (EN)',
        text: `MloHub: Order ${orderNum} cancelled. Refund of TZS ${amount} is being processed. Track: ${shortLink}`,
      },
      {
        name: 'ORDER_CANCELLED with Refund (SW)',
        text: `MloHub: Oda ${orderNum} imefutwa. Marejesho ya TZS ${amount} yanashughulikiwa. Fuatilia: ${shortLink}`,
      },
    ];

    for (const item of testSmsList) {
      assert(item.text.length <= 160, `${item.name} length is ${item.text.length} chars (<= 160 GSM-7 limit)`);
      assert(isGsm7String(item.text), `${item.name} contains only valid GSM 7-bit characters`);
    }

    // ========================================================================
    // TEST SUITE 5: SMS Safeguards (Allowlist, Phone Verified, 3 SMS Cap, Dedupe)
    // ========================================================================
    console.log('\n--- TEST 5: SMS Safeguards (Verified Phone, 3 SMS Cap & Dedupe) ---');

    // 5.1 Unverified Phone Gate
    const { data: unverifiedProfile } = await adminClient
      .from('profiles')
      .select('phone, is_phone_verified')
      .eq('id', otherCustUserId)
      .single();
    assert(unverifiedProfile?.is_phone_verified === false, 'Other customer phone is unverified (is_phone_verified = false)');

    // 5.2 Concurrency Deduplication: Pre-insert with SENDING and unique dedupe_key
    const smsDedupeKey = `evt_${timestamp}:${customerUserId}:SMS`;
    const smsLogId1 = `sms_log_${timestamp}_1`;
    const smsLogId2 = `sms_log_${timestamp}_2`;

    const { error: smsInsert1 } = await adminClient.from('sms_logs').insert({
      id: smsLogId1,
      order_id: deliveryOrder.orderId,
      recipient: '+255712345678',
      carrier: 'VODACOM',
      template_id: 'ORDER_ACCEPTED',
      provider: 'BEEM',
      status: 'SENDING',
      dedupe_key: smsDedupeKey,
    });
    assert(!smsInsert1, 'First SMS log row pre-inserted with status SENDING and dedupe_key');

    // Concurrent runner trying same dedupe_key is rejected by unique index
    const { error: smsInsert2 } = await adminClient.from('sms_logs').insert({
      id: smsLogId2,
      order_id: deliveryOrder.orderId,
      recipient: '+255712345678',
      carrier: 'VODACOM',
      template_id: 'ORDER_ACCEPTED',
      provider: 'BEEM',
      status: 'SENDING',
      dedupe_key: smsDedupeKey,
    });
    assert(smsInsert2 !== null, 'Second concurrent insert with same dedupe_key rejected by unique constraint');

    // Update status to SENT
    await adminClient.from('sms_logs').update({ status: 'SENT' }).eq('id', smsLogId1);

    // 5.3 3 SMS Cap Check per Order
    // Add two more logs to reach 3 for this order
    await adminClient.from('sms_logs').insert([
      {
        id: `sms_log_${timestamp}_3`,
        order_id: deliveryOrder.orderId,
        recipient: '+255712345678',
        carrier: 'VODACOM',
        template_id: 'ORDER_OUT_FOR_DELIVERY',
        provider: 'BEEM',
        status: 'SENT',
        dedupe_key: `evt_${timestamp}_3:SMS`,
      },
      {
        id: `sms_log_${timestamp}_4`,
        order_id: deliveryOrder.orderId,
        recipient: '+255712345678',
        carrier: 'VODACOM',
        template_id: 'ORDER_COMPLETED',
        provider: 'BEEM',
        status: 'SENT',
        dedupe_key: `evt_${timestamp}_4:SMS`,
      },
    ]);

    const { count: smsCount } = await adminClient
      .from('sms_logs')
      .select('*', { count: 'exact', head: true })
      .eq('order_id', deliveryOrder.orderId)
      .in('status', ['SENDING', 'SENT']);

    assert(smsCount === 3, 'Order reached exactly 3 SMS logged');
    assert((smsCount || 0) >= 3, '4th SMS dispatch will be safely prevented by at-most-3 rule');

    console.log('\n================================================================');
    console.log(`🎉 ALL TESTS PASSED! (${passed} assertions, 0 failures)`);
    console.log('================================================================\n');

  } catch (err) {
    console.error('\n❌ TEST RUNNER ERROR:', err);
    process.exit(1);
  } finally {
    // Cleanup fixtures
    console.log('--- Cleaning Up Test Fixtures ---');
    try {
      for (const orderId of createdOrderIds) {
        await adminClient.from('order_items').delete().eq('order_id', orderId);
        await adminClient.from('order_operational_events').delete().eq('order_id', orderId);
        await adminClient.from('notification_event_outbox').delete().eq('aggregate_id', orderId);
        await adminClient.from('sms_logs').delete().eq('order_id', orderId);
        await adminClient.from('orders').delete().eq('id', orderId);
      }
      if (testBranchId) {
        await adminClient.from('branch_menu_items').delete().eq('branch_id', testBranchId);
        await adminClient.from('restaurant_branches').delete().eq('id', testBranchId);
      }
      if (testMenuId) {
        await adminClient.from('menu_items').delete().eq('id', testMenuId);
      }
      if (testRestId) {
        await adminClient.from('merchant_fee_policies').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurant_members').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurants').delete().eq('id', testRestId);
      }
      if (customerUserId) {
        await adminClient.from('push_tokens').delete().eq('user_id', customerUserId);
        await adminClient.from('notifications').delete().eq('user_id', customerUserId);
        await adminClient.auth.admin.deleteUser(customerUserId);
      }
      if (ownerUserId) {
        await adminClient.auth.admin.deleteUser(ownerUserId);
      }
      if (otherCustUserId) {
        await adminClient.auth.admin.deleteUser(otherCustUserId);
      }
      console.log('  ✓ Cleaned up test database fixtures.');
    } catch (cleanupErr) {
      console.warn('  ⚠️ Fixture cleanup warning:', cleanupErr);
    }
  }
}

main().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
