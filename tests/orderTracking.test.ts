/**
 * ============================================================================
 * MLOHUB HONEST LIVE TRACKING, ARRIVAL ESTIMATES & PHONE MAPPING UNIT SUITE
 * ============================================================================
 */

import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { formatDarTime, getDarEsSalaamTime } from '../utils/openingStatus';

export async function runOrderTrackingTestSuite(): Promise<void> {
  console.log('\n================================================================');
  console.log('⏱️  MLOHUB HONEST LIVE ORDER TRACKING & TIMEZONE SUITE');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // Scenario 1: Migration Syntax & Schema Invariants
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 1: Migration Schema & Function Invariants ---');

  const migrationPath = path.resolve(
    __dirname,
    '..',
    'supabase',
    'migrations',
    '20261130000001_order_honest_tracking_and_contact.sql'
  );
  assert(fs.existsSync(migrationPath), 'Migration 20261130000001 file exists');
  const migrationContent = fs.readFileSync(migrationPath, 'utf8');

  // 1. Column extensions on orders
  assert(migrationContent.includes('ADD COLUMN IF NOT EXISTS estimated_ready_at TIMESTAMPTZ,'), 'Adds estimated_ready_at to orders');
  assert(migrationContent.includes('ADD COLUMN IF NOT EXISTS preparing_at TIMESTAMPTZ,'), 'Adds preparing_at to orders');
  assert(migrationContent.includes('ADD COLUMN IF NOT EXISTS out_for_delivery_at TIMESTAMPTZ,'), 'Adds out_for_delivery_at to orders');
  assert(migrationContent.includes('ADD COLUMN IF NOT EXISTS promised_at TIMESTAMPTZ;'), 'Adds promised_at to orders');

  // 2. Column extension on restaurant_branches
  assert(migrationContent.includes('ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(30);'), 'Adds contact_phone to restaurant_branches');

  // 3. get_order_refund_status RPC Security & Search Path
  assert(migrationContent.includes('CREATE OR REPLACE FUNCTION public.get_order_refund_status(p_order_id VARCHAR(80))'), 'Creates get_order_refund_status RPC');
  assert(migrationContent.includes('SECURITY DEFINER'), 'RPCs are SECURITY DEFINER');
  assert(migrationContent.includes('SET search_path = public, pg_temp'), 'RPC sets immutable search_path');
  assert(migrationContent.includes('GRANT EXECUTE ON FUNCTION public.get_order_refund_status(VARCHAR) TO authenticated;'), 'get_order_refund_status granted to authenticated');
  assert(migrationContent.includes('REVOKE ALL ON FUNCTION public.get_order_refund_status(VARCHAR) FROM PUBLIC;'), 'get_order_refund_status revoked from PUBLIC');

  // 4. transition_restaurant_order Arrival Invariants
  assert(
    migrationContent.includes('IF p_next_status = \'ACCEPTED\' AND v_order.estimated_ready_at IS NULL THEN'),
    'Sets estimated_ready_at and promised_at ONLY the FIRST time order is ACCEPTED (when NULL)'
  );
  assert(
    migrationContent.includes('status = (CASE WHEN p_next_status = \'REJECTED\' THEN \'CANCELLED\' ELSE p_next_status END)::public.order_status_enum,'),
    'Maps REJECTED to CANCELLED for order_status_enum compatibility'
  );
  assert(
    migrationContent.includes('LEFT(p_cancellation_reason, 50)'),
    'Truncates reason_code to VARCHAR(50) limit in order_operational_events'
  );

  // ---------------------------------------------------------------------------
  // Scenario 2: Africa/Dar_es_Salaam (UTC+3) Time Formatting & Fallback Safety
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 2: Africa/Dar_es_Salaam Time Formatting & Null Safety ---');

  // UTC noon (12:00 UTC) must be 15:00 in Dar es Salaam (UTC+3)
  const utcDate1 = new Date('2026-11-30T12:00:00.000Z');
  const darFormatted1 = formatDarTime(utcDate1);
  assert(darFormatted1 === '15:00', `formatDarTime(12:00 UTC) === '15:00' (received ${darFormatted1})`);

  // UTC evening (22:45 UTC) must be 01:45 next day in Dar es Salaam
  const utcDate2 = new Date('2026-11-30T22:45:00.000Z');
  const darFormatted2 = formatDarTime(utcDate2);
  assert(darFormatted2 === '01:45', `formatDarTime(22:45 UTC) === '01:45' (received ${darFormatted2})`);

  // ISO string inputs
  assert(formatDarTime('2026-11-30T07:15:00.000Z') === '10:15', 'Handles ISO string correctly');

  // Null, undefined, empty, or invalid dates must NEVER return "Invalid date" or crash
  assert(formatDarTime(null) === '', 'formatDarTime(null) returns empty string');
  assert(formatDarTime(undefined) === '', 'formatDarTime(undefined) returns empty string');
  assert(formatDarTime('') === '', 'formatDarTime("") returns empty string');
  assert(formatDarTime('not-a-valid-date') === '', 'formatDarTime(invalid) returns empty string without crashing');
  assert(formatDarTime(new Date(NaN)) === '', 'formatDarTime(NaN Date) returns empty string');

  // ---------------------------------------------------------------------------
  // Scenario 3: Domain Types & Repository Security Invariants
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 3: Domain Types & Repository Invariants ---');

  const domainTypesPath = path.resolve(__dirname, '..', 'types', 'domain.ts');
  const domainTypes = fs.readFileSync(domainTypesPath, 'utf8');
  assert(domainTypes.includes('estimatedReadyAt?: string;'), 'Order domain type includes estimatedReadyAt');
  assert(domainTypes.includes('promisedAt?: string;'), 'Order domain type includes promisedAt');
  assert(domainTypes.includes('preparingAt?: string;'), 'Order domain type includes preparingAt');
  assert(domainTypes.includes('outForDeliveryAt?: string;'), 'Order domain type includes outForDeliveryAt');
  assert(domainTypes.includes('restaurantContactPhone?: string;'), 'Order domain type includes restaurantContactPhone');

  // In restaurants.repository.ts, phone MUST be '' (never payout_phone_number fallback)
  const restRepoPath = path.resolve(__dirname, '..', 'repositories', 'restaurants.repository.ts');
  const restQueriesPath = path.resolve(__dirname, '..', 'repositories', 'restaurants', 'queries.repository.ts');
  const restRepoContent = fs.readFileSync(restRepoPath, 'utf8') + '\n' + fs.readFileSync(restQueriesPath, 'utf8');
  assert(restRepoContent.includes("phone: '',"), 'Restaurants repository sets phone to empty string');
  assert(!restRepoContent.includes('phone: row.phone || row.payout_phone_number'), 'Restaurants repository removed payout_phone_number fallback');

  // In orders.repository.ts, restaurantContactPhone is mapped from restaurant_branches(contact_phone)
  const ordersRepoPath = path.resolve(__dirname, '..', 'repositories', 'orders.repository.ts');
  const ordersRepoContent = fs.readFileSync(ordersRepoPath, 'utf8');
  assert(
    ordersRepoContent.includes('restaurant_branches?.contact_phone') || ordersRepoContent.includes('restaurantContactPhone:'),
    'Orders repository maps contact_phone'
  );
  assert(ordersRepoContent.includes('getOrderRefundStatus'), 'Orders repository provides getOrderRefundStatus helper');

  // ---------------------------------------------------------------------------
  // Scenario 4: Swahili Time Grammar & Bilingual Localization
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 4: Swahili Time Grammar & Bilingual Consistency ---');

  const baseEnPath = path.resolve(__dirname, '..', 'i18n', 'base.en.ts');
  const baseSwPath = path.resolve(__dirname, '..', 'i18n', 'base.sw.ts');
  const langContent = fs.readFileSync(baseEnPath, 'utf8') + '\n' + fs.readFileSync(baseSwPath, 'utf8');

  // Swahili time check: Swahili time counts from 6am, so 24-hr digits must NOT have "saa" prefixed
  assert(langContent.includes("trackingArrivesBy: 'Itafika kabla ya',"), 'Swahili arrival prefix omits "saa" before 24-hour digits');
  assert(langContent.includes("trackingReadyBy: 'Itakuwa tayari kabla ya',"), 'Swahili ready prefix');
  assert(langContent.includes("trackingInMinutes: 'baada ya dakika {min}',"), 'Swahili minutes left natural phrasing');
  assert(langContent.includes("trackingActiveBannerArrives: 'litafika kabla ya',"), 'Swahili active banner arrives phrasing');

  // Active banner presence in English and Swahili
  assert(langContent.includes("trackingActiveBannerPrefix: 'Agizo lako kutoka',"), 'Swahili active banner prefix');
  assert(langContent.includes("trackingActiveBannerPrefix: 'Your order from',"), 'English active banner prefix');

  // ---------------------------------------------------------------------------
  // Scenario 5: Shared Realtime Hook Singleton & Support WhatsApp
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 5: Single Realtime Channel Hook & WhatsApp Link ---');

  const hookPath = path.resolve(__dirname, '..', 'hooks', 'useActiveOrders.ts');
  assert(fs.existsSync(hookPath), 'hooks/useActiveOrders.ts exists');
  const hookContent = fs.readFileSync(hookPath, 'utf8');
  assert(hookContent.includes('SINGLETON SHARED REALTIME') && hookContent.includes('realtimeUnsub'), 'useActiveOrders uses singleton subscription');
  assert(hookContent.includes('AppState.addEventListener'), 'useActiveOrders refreshes on foreground');

  const arrivalCardPath = path.resolve(__dirname, '..', 'components', 'orders', 'ArrivalCard.tsx');
  const arrivalCardContent = fs.readFileSync(arrivalCardPath, 'utf8');
  assert(
    arrivalCardContent.includes('PlatformSwitchesRepository.getPublicSwitches') &&
      !arrivalCardContent.includes('EXPO_PUBLIC_SUPPORT_WHATSAPP') &&
      arrivalCardContent.includes('SupportTicketModal'),
    'ArrivalCard loads support contact from platform settings with in-app SupportTicketModal fallback'
  );
  assert(arrivalCardContent.includes('Linking.openURL'), 'ArrivalCard opens phone and whatsapp links');

  console.log('\n================================================================');
  console.log('✓ ALL ORDER TRACKING & TIMEZONE CHECKS PASSED');
  console.log('================================================================\n');
}
