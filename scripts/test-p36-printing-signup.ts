/**
 * Prompt P3-6 Live Staging Verification Script
 * Verifies printer settings RPC, order print count RPC, configurable document
 * requirements table + admin guard, and admin call phone verification guard.
 * Refuses production (rrebkpeumvqffuwtqvje).
 */
import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

function loadEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

const repoRoot = path.resolve(__dirname, '..');
const env = { ...loadEnvFile(path.join(repoRoot, '.env.staging')), ...process.env };
const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL || '';
const anonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !anonKey) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.staging');
  process.exit(1);
}
if (supabaseUrl.includes('rrebkpeumvqffuwtqvje')) {
  console.error('REFUSED: Staging test script must NEVER run against production (rrebkpeumvqffuwtqvje).');
  process.exit(1);
}

function getDemoCreds(emailNeedle: string): { email: string; password: string } {
  const demoDoc = fs.readFileSync(path.join(repoRoot, 'docs', 'demo-accounts.local.md'), 'utf8');
  for (const line of demoDoc.split(/\r?\n/)) {
    if (!line.includes(emailNeedle)) continue;
    const cols = line.split('|').map((s) => s.trim().replace(/^`|`$/g, ''));
    const idx = cols.findIndex((c) => c.includes(emailNeedle));
    if (idx >= 0 && cols[idx + 2]) return { email: emailNeedle, password: cols[idx + 2] };
  }
  throw new Error(`Could not find demo credentials for ${emailNeedle}`);
}

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string) {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}`);
    failed++;
  }
}

async function main() {
  console.log('\n=== P3-6 Staging Verification ===');
  const anonClient = createClient(supabaseUrl, anonKey);

  // 1. Public read of document_requirement_configs
  const { data: docConfigs, error: docErr } = await anonClient
    .from('document_requirement_configs')
    .select('document_type, required_stage');
  check(!docErr && Array.isArray(docConfigs) && docConfigs.length >= 6, `document_requirement_configs readable (${docConfigs?.length ?? 0} rows)`);
  const lic = docConfigs?.find((d: any) => d.document_type === 'BUSINESS_LICENSE');
  const vid = docConfigs?.find((d: any) => d.document_type === 'KITCHEN_VIDEO');
  check(lic?.required_stage === 'GO_LIVE', 'BUSINESS_LICENSE defaults to GO_LIVE');
  check(vid?.required_stage === 'OPTIONAL', 'KITCHEN_VIDEO defaults to OPTIONAL');

  // 2. Sign in as demo owner
  const ownerCreds = getDemoCreds('demo.owner@mlohub.demo');
  const ownerClient = createClient(supabaseUrl, anonKey);
  const { error: signInErr } = await ownerClient.auth.signInWithPassword(ownerCreds);
  check(!signInErr, 'Signed in as demo owner on staging');

  // 3. Find owner's branch via restaurant_members + restaurant_branches
  const { data: userData } = await ownerClient.auth.getUser();
  const { data: memberships } = await ownerClient
    .from('restaurant_members')
    .select('restaurant_id')
    .eq('user_id', userData.user?.id);
  const restId = memberships?.[0]?.restaurant_id;
  check(Boolean(restId), 'Located owner restaurant');

  const { data: ws, error: wsErr } = await ownerClient.rpc('get_portal_workspace', {
    p_restaurant_id: restId,
    p_branch_id: null,
  });
  const branchId = ws?.branches?.[0]?.id;
  check(!wsErr && Boolean(branchId), 'Loaded owner primary branch from get_portal_workspace');

  // 4. Update printer settings to 58mm / EN / BLE and back to 80mm / SW / BROWSER
  const { data: p1, error: p1Err } = await ownerClient.rpc('update_branch_printer_settings_secure', {
    p_branch_id: branchId,
    p_paper_width_mm: 58,
    p_ticket_language: 'en',
    p_printer_mode: 'BLE',
  });
  check(!p1Err && p1?.ticket_paper_width_mm === 58 && p1?.ticket_language === 'en' && p1?.printer_mode === 'BLE', 'update_branch_printer_settings_secure saves 58mm / EN / BLE');

  const { data: p2, error: p2Err } = await ownerClient.rpc('update_branch_printer_settings_secure', {
    p_branch_id: branchId,
    p_paper_width_mm: 80,
    p_ticket_language: 'sw',
    p_printer_mode: 'BROWSER',
  });
  check(!p2Err && p2?.ticket_paper_width_mm === 80 && p2?.ticket_language === 'sw' && p2?.printer_mode === 'BROWSER', 'update_branch_printer_settings_secure restores 80mm / SW / BROWSER');

  // 5. Increment order print count on an active/recent order if present
  const { data: recentOrders } = await ownerClient
    .from('orders')
    .select('id, print_count')
    .eq('restaurant_id', restId)
    .limit(1);
  if (recentOrders && recentOrders[0]) {
    const before = Number(recentOrders[0].print_count ?? 0);
    const { data: inc, error: incErr } = await ownerClient.rpc('increment_order_print_count_secure', {
      p_order_id: recentOrders[0].id,
    });
    check(!incErr && Number(inc?.print_count) === before + 1, `increment_order_print_count_secure incremented print_count (${before} -> ${inc?.print_count})`);
  } else {
    check(true, 'No orders yet for print_count test (skipped safely)');
  }

  // 6. Non-admin (owner) gets 403 on update_document_requirement_config_secure
  const { error: docUpdErr } = await ownerClient.rpc('update_document_requirement_config_secure', {
    p_document_type: 'BUSINESS_LICENSE',
    p_required_stage: 'OPTIONAL',
  });
  check(Boolean(docUpdErr && /403|admin/i.test(docUpdErr.message)), 'Owner gets 403 on update_document_requirement_config_secure');

  // 7. Non-admin (owner) gets 403 on record_application_admin_phone_verification_secure
  const { error: phoneVerifyErr } = await ownerClient.rpc('record_application_admin_phone_verification_secure', {
    p_application_id: '00000000-0000-0000-0000-000000000000',
    p_note: 'Unauthorized test',
  });
  check(Boolean(phoneVerifyErr && /403|admin/i.test(phoneVerifyErr.message)), 'Owner gets 403 on record_application_admin_phone_verification_secure');

  console.log(`\nP3-6 Staging Results: ${passed} Passed | ${failed} Failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
