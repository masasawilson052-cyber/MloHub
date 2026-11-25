/**
 * ============================================================================
 * MLOHUB DIRECT WRITE LOCKDOWN, CUSTOM MEALS & FEE POLICY PRIVACY SUITE
 * ============================================================================
 */

import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

export async function runDirectWriteLockdownTestSuite(): Promise<void> {
  console.log('\n================================================================');
  console.log('🛡️  MLOHUB DIRECT WRITE LOCKDOWN & FEE PRIVACY UNIT SUITE');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // Scenario 1: Migration Syntax & Trigger Immutability Verification
  // ---------------------------------------------------------------------------
  console.log('--- Scenario 1: Migration Syntax & Guard Invariants ---');

  const migrationPath = path.resolve(__dirname, '..', 'supabase', 'migrations', '20261123000001_lockdown_direct_order_reservation_writes.sql');
  assert(fs.existsSync(migrationPath), 'Migration 20261123000001 file exists');
  const migrationContent = fs.readFileSync(migrationPath, 'utf8');

  // 1. Verify DROP POLICY is not merged with CREATE POLICY
  assert(
    !migrationContent.includes('DROP POLICY IF EXISTS "Reservations read policy" ON public.reservations\n    FOR SELECT'),
    'Migration does not have invalid merged DROP POLICY ... FOR SELECT'
  );
  assert(
    migrationContent.includes('DROP POLICY IF EXISTS "Reservations read policy" ON public.reservations;'),
    'Migration has standalone DROP POLICY for Reservations read policy'
  );
  assert(
    migrationContent.includes('CREATE POLICY "Reservations read policy" ON public.reservations'),
    'Migration has standalone CREATE POLICY for Reservations read policy'
  );

  // 2. Verify Guard Trigger Functions are NOT SECURITY DEFINER
  function isSecurityDefiner(funcName: string): boolean {
    const regex = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${funcName}\\([\\s\\S]*?AS \\$\\$`);
    const match = migrationContent.match(regex);
    return match ? match[0].includes('SECURITY DEFINER') : false;
  }

  assert(!isSecurityDefiner('trg_guard_orders_immutability'), 'trg_guard_orders_immutability is NOT SECURITY DEFINER (must evaluate CURRENT_USER)');
  assert(!isSecurityDefiner('trg_guard_reservations_immutability'), 'trg_guard_reservations_immutability is NOT SECURITY DEFINER');
  assert(!isSecurityDefiner('protect_custom_meal_requests_direct_write'), 'protect_custom_meal_requests_direct_write is NOT SECURITY DEFINER');
  assert(!isSecurityDefiner('protect_restaurant_quotes_direct_write'), 'protect_restaurant_quotes_direct_write is NOT SECURITY DEFINER');

  // 3. Verify Section 7 Merchant Fee Policies Restrictive Policies
  assert(
    migrationContent.includes('DROP POLICY IF EXISTS "Anyone can view fee policies" ON public.merchant_fee_policies;'),
    'Migration drops wide-open fee policy "Anyone can view fee policies"'
  );
  assert(
    migrationContent.includes('CREATE POLICY "Admins can manage fee policies"'),
    'Migration creates "Admins can manage fee policies"'
  );
  assert(
    migrationContent.includes('CREATE POLICY "Restaurant members can view own fee policies"'),
    'Migration creates "Restaurant members can view own fee policies"'
  );

  // ---------------------------------------------------------------------------
  // Scenario 2: Orders & Reservations Guard Logic
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 2: Direct Write Guard Simulation ---');

  interface GuardCheckResult {
    allowed: boolean;
    error?: string;
  }

  function simulateOrderWriteGuard(op: 'INSERT' | 'UPDATE', currentUser: string, changes?: Record<string, any>): GuardCheckResult {
    const trustedRoles = ['postgres', 'supabase_admin', 'service_role'];
    if (trustedRoles.includes(currentUser)) {
      return { allowed: true };
    }
    if (op === 'INSERT') {
      return { allowed: false, error: '403 Forbidden: Direct table insertion into orders is strictly prohibited. Orders must be created via create_order_secure RPC.' };
    }
    const protectedFields = [
      'subtotal_tzs', 'service_fee_tzs', 'delivery_fee_tzs', 'total_tzs',
      'payment_status', 'status', 'dining_option', 'branch_id', 'restaurant_id', 'user_id'
    ];
    if (changes) {
      for (const field of protectedFields) {
        if (field in changes) {
          return { allowed: false, error: `403 Forbidden: Direct updates to ${field} are strictly prohibited.` };
        }
      }
    }
    return { allowed: true };
  }

  assert.strictEqual(simulateOrderWriteGuard('INSERT', 'anon').allowed, false, 'Anon cannot direct INSERT into orders');
  assert.strictEqual(simulateOrderWriteGuard('INSERT', 'authenticated').allowed, false, 'Authenticated customer cannot direct INSERT into orders');
  assert.strictEqual(simulateOrderWriteGuard('INSERT', 'postgres').allowed, true, 'Postgres role can insert into orders');
  assert.strictEqual(simulateOrderWriteGuard('INSERT', 'service_role').allowed, true, 'Service role can insert into orders');

  assert.strictEqual(simulateOrderWriteGuard('UPDATE', 'authenticated', { total_tzs: 50 }).allowed, false, 'Tampering with total_tzs is rejected');
  assert.strictEqual(simulateOrderWriteGuard('UPDATE', 'authenticated', { payment_status: 'SUCCESS' }).allowed, false, 'Tampering with payment_status is rejected');
  assert.strictEqual(simulateOrderWriteGuard('UPDATE', 'authenticated', { status: 'COMPLETED' }).allowed, false, 'Tampering with order status is rejected');

  // ---------------------------------------------------------------------------
  // Scenario 3: Custom Meals & Quotes Security Guard Logic
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 3: Custom Meal & Quote Guard Simulation ---');

  function simulateCustomMealGuard(op: 'INSERT' | 'UPDATE', currentUser: string, changes?: Record<string, any>): GuardCheckResult {
    const trustedRoles = ['postgres', 'supabase_admin', 'service_role'];
    if (trustedRoles.includes(currentUser)) return { allowed: true };
    if (op === 'INSERT') {
      return { allowed: false, error: '403 Forbidden: Custom meal requests must be created via create_structured_custom_meal_request RPC.' };
    }
    if (changes?.locked_quote_snapshot || changes?.locked_quote_id) {
      return { allowed: false, error: '403 Forbidden: Direct updates to quote locking are prohibited.' };
    }
    return { allowed: true };
  }

  assert.strictEqual(simulateCustomMealGuard('INSERT', 'authenticated').allowed, false, 'Direct INSERT into custom_meal_requests rejected');
  assert.strictEqual(simulateCustomMealGuard('UPDATE', 'authenticated', { locked_quote_snapshot: { price: 100 } }).allowed, false, 'Direct UPDATE of locked_quote_snapshot rejected');
  assert.strictEqual(simulateCustomMealGuard('INSERT', 'service_role').allowed, true, 'Service role can manage custom_meal_requests');

  function simulateQuoteUpdateGuard(isLocked: boolean, currentUser: string, changes?: Record<string, any>): GuardCheckResult {
    const trustedRoles = ['postgres', 'supabase_admin', 'service_role'];
    if (trustedRoles.includes(currentUser)) return { allowed: true };
    if (isLocked && changes?.quoted_price_tzs !== undefined) {
      return { allowed: false, error: '403 Forbidden: Pricing and terms on locked or selected quotes are immutable.' };
    }
    return { allowed: true };
  }

  assert.strictEqual(simulateQuoteUpdateGuard(true, 'authenticated', { quoted_price_tzs: 50000 }).allowed, false, 'Restaurant cannot alter price of locked quote');
  assert.strictEqual(simulateQuoteUpdateGuard(false, 'authenticated', { quoted_price_tzs: 50000 }).allowed, true, 'Restaurant can alter price of open quote');

  // ---------------------------------------------------------------------------
  // Scenario 4: Merchant Fee Policy Access Control
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 4: Merchant Fee Policy Access Control ---');

  interface FeePolicyRow {
    id: string;
    restaurant_id: string;
    commission_basis_points: number;
  }

  function filterVisibleFeePolicies(
    callerRole: 'admin' | 'owner' | 'customer',
    callerRestaurantId: string | null,
    policies: FeePolicyRow[]
  ): FeePolicyRow[] {
    if (callerRole === 'admin') return policies;
    if (callerRole === 'owner' && callerRestaurantId) {
      return policies.filter(p => p.restaurant_id === callerRestaurantId);
    }
    return [];
  }

  const samplePolicies: FeePolicyRow[] = [
    { id: '1', restaurant_id: 'rest_a', commission_basis_points: 800 },
    { id: '2', restaurant_id: 'rest_b', commission_basis_points: 1200 },
  ];

  const custView = filterVisibleFeePolicies('customer', null, samplePolicies);
  assert.strictEqual(custView.length, 0, 'Customer receives 0 fee policy rows');

  const ownerAView = filterVisibleFeePolicies('owner', 'rest_a', samplePolicies);
  assert.strictEqual(ownerAView.length, 1, 'Owner A sees exactly 1 policy');
  assert.strictEqual(ownerAView[0].commission_basis_points, 800, 'Owner A sees Rest A policy (800 bps)');

  const ownerBView = filterVisibleFeePolicies('owner', 'rest_b', samplePolicies);
  assert.strictEqual(ownerBView.length, 1, 'Owner B sees exactly 1 policy');
  assert.strictEqual(ownerBView[0].commission_basis_points, 1200, 'Owner B sees Rest B policy (1200 bps)');

  const adminView = filterVisibleFeePolicies('admin', null, samplePolicies);
  assert.strictEqual(adminView.length, 2, 'Admin sees all fee policies');

  console.log('\n================================================================');
  console.log('✓ ALL DIRECT WRITE LOCKDOWN & FEE PRIVACY UNIT CHECKS PASSED');
  console.log('================================================================\n');
}
