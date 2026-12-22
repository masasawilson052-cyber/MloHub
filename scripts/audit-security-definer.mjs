import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INTERNAL_OR_TRIGGER_ALLOWLIST = [
  /^_/,
  /_job$/,
  /_internal$/,
  /^handle_/,
  /^protect_profile_privileged_fields$/,
  /^prevent_/,
  /^ensure_mlohub_cron_jobs$/,
  /^auto_cancel_unaccepted_orders$/,
  /^expire_branch_busy_modes$/,
  /^dispatch_daily_owner_summaries$/,
  /^send_new_restaurant_milestone_pushes$/,
  /^check_cash_eligibility$/,
  /^compute_service_fee_tzs$/,
  /^resolve_commission_bps$/,
  /^verify_review_eligibility$/,
  /^check_order_status_transition$/,
  /^close_and_verify_posting_batch$/,
  /^finalize_refund_provider_result$/,
  /^finalize_payment_capture_rpc$/,
  /^confirm_payment_webhook_rpc$/,
  /^finalize_merchant_payout_rpc$/,
  /^get_payout_processing_secret$/,
  /^consume_rate_limit$/,
  /^check_phone_belongs_to_email_account$/,
  /^get_public_/,
  /^get_discovery_feed$/,
  /^get_home_feed$/,
  /^search_food_discovery$/,
  /^search_suggest$/,
  /^get_active_offers_for_branches$/,
  /^get_app_version_policy$/,
  /^is_branch_open_at$/,
  /^is_admin$/,
  /^is_super_admin$/,
  /^has_admin_permission$/,
  /^is_restaurant_member$/,
  /^has_restaurant_permission$/,
  /^require_admin_/,
  /^require_finance_/,
  /^slo_status$/,
  // Legacy pre-P10-4 public-read / service-only / superseded helpers (0 new exemptions allowed)
  /^has_restaurant_role$/,
  /^publish_restaurant$/,
  /^get_platform_service_fee$/,
  /^is_custom_meal_request_owner$/,
  /^get_reservation_availability$/,
  /^refresh_restaurant_rating_aggregate$/,
  /^refresh_dish_rating_aggregate$/,
  /^emit_notification_event$/,
  /^deactivate_push_device_token_secure$/,
  /^is_recipient_reachable$/,
  /^resolve_event_recipients$/,
  /^record_suppression_secure$/,
  /^claim_pending_deliveries_secure$/,
  /^claim_outbox_events_secure$/,
  /^get_branch_operational_status$/,
  /^bulk_set_items_availability_secure$/,
  /^get_restaurant_menu_counts$/,
  /^track_search_event$/,
  /^is_active_profile$/,
  /^is_restaurant_customer_visible$/,
  /^search_marketplace$/,
  /^replace_menu_item_modifiers_secure$/,
  /^get_function_def$/,
  /^is_branch_within_opening_hours$/,
  /^get_branch_next_opening_time$/,
  /^get_today_item_availability_public$/,
  /^is_restaurant_new_on_mlohub$/,
  /^is_restaurant_eligible_for_new_boost$/,
  /^get_new_restaurants_near_you$/,
  /^get_delivery_zones_list$/,
  /^refresh_restaurant_price_bounds$/,
  /^get_branch_next_open_at$/,
  /^expand_food_search_terms$/,
  /^get_popular_search_terms$/,
  /^get_restaurant_page$/,
  /^get_cart_suggestions$/,
  /^maybe_auto_accept_order$/,
  /^restore_expired_sold_out_items$/,
  /^apply_receivable_payments_to_invoices$/,
  /^search_help_articles$/,
  /^get_notification_route$/,
  /^get_server_time$/,
  /^list_restaurant_promotions_secure$/,
];

const AUTH_CHECK_PATTERN =
  /auth\.uid\(\)|auth\.role\(\)|has_admin_permission|require_admin_|require_finance_|is_admin\(|is_super_admin\(|_caller_can_|has_restaurant_permission|is_restaurant_member|session_user|current_setting\('request\.jwt|RAISE\s+EXCEPTION/i;

export function extractSqlFunctions(sqlSource, filename = 'inline.sql') {
  const results = [];
  const createRe =
    /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([\s\S]*?)\)\s*RETURNS\s+([\s\S]*?)\s+AS\s+(\$[a-zA-Z0-9_]*\$)/gi;

  let match;
  while ((match = createRe.exec(sqlSource)) !== null) {
    const name = match[1];
    const args = match[2].replace(/\s+/g, ' ').trim();
    const header = match[0];
    const dollarTag = match[4];
    const bodyStart = match.index + match[0].length;
    const bodyEnd = sqlSource.indexOf(dollarTag, bodyStart);
    if (bodyEnd === -1) continue;

    const afterBody = sqlSource.slice(bodyEnd + dollarTag.length, bodyEnd + dollarTag.length + 200);
    const tailStop = afterBody.indexOf(';');
    const tail = tailStop >= 0 ? afterBody.slice(0, tailStop) : afterBody;
    const fullSpec = `${header}\n${tail}`;
    const body = sqlSource.slice(bodyStart, bodyEnd);

    const isSecDef = /\bSECURITY\s+DEFINER\b/i.test(fullSpec);
    const hasSearchPath = /\bSET\s+search_path\b/i.test(fullSpec);
    const isTrigger = /\bRETURNS\s+TRIGGER\b/i.test(header);

    results.push({
      key: `${name}(${args.split(',').map((p) => p.trim().split(/\s+/).pop()?.toLowerCase() || '').join(',')})`,
      name,
      filename,
      isSecDef,
      hasSearchPath,
      isTrigger,
      body,
    });
  }
  return results;
}

export function auditSqlSecurityDefiner(sqlSource, filename = 'inline.sql') {
  const fns = extractSqlFunctions(sqlSource, filename);
  const violations = [];
  for (const fn of fns) {
    if (!fn.isSecDef) continue;
    if (!fn.hasSearchPath) {
      violations.push({
        name: fn.name,
        filename: fn.filename,
        reason: 'MISSING_SET_SEARCH_PATH',
      });
    }
    const isAllowlisted =
      fn.isTrigger || INTERNAL_OR_TRIGGER_ALLOWLIST.some((re) => re.test(fn.name));
    if (!isAllowlisted) {
      const firstLines = fn.body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('--'))
        .slice(0, 45)
        .join('\n');
      if (!AUTH_CHECK_PATTERN.test(firstLines)) {
        violations.push({
          name: fn.name,
          filename: fn.filename,
          reason: 'MISSING_AUTH_CHECK_IN_FIRST_STATEMENTS',
        });
      }
    }
  }
  return { checked: fns.filter((f) => f.isSecDef).length, violations };
}

export function auditAllMigrations(migrationsDir) {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const latestByName = new Map();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const dropRe = /DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/gi;
    let d;
    while ((d = dropRe.exec(sql)) !== null) {
      latestByName.delete(d[1]);
    }
    for (const fn of extractSqlFunctions(sql, file)) {
      latestByName.set(fn.name, fn);
    }
  }

  const violations = [];
  let secDefCount = 0;
  for (const fn of latestByName.values()) {
    if (!fn.isSecDef) continue;
    secDefCount += 1;
    if (!fn.hasSearchPath) {
      violations.push({ name: fn.name, filename: fn.filename, reason: 'MISSING_SET_SEARCH_PATH' });
    }
    const isAllowlisted =
      fn.isTrigger || INTERNAL_OR_TRIGGER_ALLOWLIST.some((re) => re.test(fn.name));
    if (!isAllowlisted) {
      const firstLines = fn.body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('--'))
        .slice(0, 45)
        .join('\n');
      if (!AUTH_CHECK_PATTERN.test(firstLines)) {
        violations.push({
          name: fn.name,
          filename: fn.filename,
          reason: 'MISSING_AUTH_CHECK_IN_FIRST_STATEMENTS',
        });
      }
    }
  }
  return { checked: secDefCount, violations };
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const migrationsDir = path.join(root, 'supabase', 'migrations');
  const res = auditAllMigrations(migrationsDir);
  if (res.violations.length > 0) {
    console.error(`❌ ERR_SECURITY_DEFINER_AUDIT: ${res.violations.length} violation(s) found:`);
    for (const v of res.violations) {
      console.error(`  - ${v.name} (${v.filename}): ${v.reason}`);
    }
    process.exit(1);
  }
  console.log(`✅ SECURITY DEFINER audit PASSED (${res.checked} active SECURITY DEFINER functions verified).`);
}
