import * as fs from 'fs';
import * as path from 'path';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/translate';
import { ADMIN_NAV_ITEMS, VALID_ADMIN_TABS } from '../components/admin/adminNavConfig';

export function runP53OperationsZonesSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      passed++;
    } else {
      failed++;
      console.error(`  FAIL [P5-3]: ${label}`);
    }
  };

  console.log('\n--- Running Prompt P5-3: Unified Operations & Service Zones Suite ---');

  // 1. i18n parity
  const enKeys = Object.keys(AREA_TRANSLATIONS_EN).filter(
    (k) =>
      k.startsWith('admin.operations.') ||
      k.startsWith('admin.zones.') ||
      k === 'admin.nav.operations' ||
      k === 'admin.nav.serviceZones'
  );
  assert(enKeys.length >= 35, `operationsZones EN keys present (${enKeys.length})`);
  const missingSw = enKeys.filter((k) => !AREA_TRANSLATIONS_SW[k] || AREA_TRANSLATIONS_SW[k].trim().length === 0);
  assert(missingSw.length === 0, `operationsZones SW parity (missing: ${missingSw.join(', ')})`);

  // 2. Old 3 tabs removed; unified OPERATIONS + SERVICE_ZONES wired
  assert(!VALID_ADMIN_TABS.includes('LIVE' as any), 'Legacy LIVE tab removed from VALID_ADMIN_TABS');
  assert(!VALID_ADMIN_TABS.includes('OVERVIEW' as any), 'Legacy OVERVIEW tab removed from VALID_ADMIN_TABS');
  assert(!VALID_ADMIN_TABS.includes('ORDERS' as any), 'Legacy ORDERS tab removed from VALID_ADMIN_TABS');
  const opsNav = ADMIN_NAV_ITEMS.find((i) => i.id === 'OPERATIONS');
  const zonesNav = ADMIN_NAV_ITEMS.find((i) => i.id === 'SERVICE_ZONES');
  assert(opsNav?.requiredPermission === 'ops.view', 'OPERATIONS requires ops.view');
  assert(zonesNav?.requiredPermission === 'ops.view', 'SERVICE_ZONES requires ops.view');

  // 3. Zone repository contracts
  const zonesRepo = fs.readFileSync(path.join(process.cwd(), 'repositories', 'adminZones.repository.ts'), 'utf8');
  assert(zonesRepo.includes('get_admin_service_zones_overview'), 'zones repo calls get_admin_service_zones_overview');
  assert(zonesRepo.includes('pause_service_zone_secure'), 'zones repo calls pause_service_zone_secure');
  assert(zonesRepo.includes('resume_service_zone_secure'), 'zones repo calls resume_service_zone_secure');

  // 4. process-notification-outbox treats KITCHEN_OFFLINE as SMS-eligible without requiring an order
  const outboxProc = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'functions', 'process-notification-outbox', 'channels', 'sms.ts'),
    'utf8'
  );
  assert(outboxProc.includes("'KITCHEN_OFFLINE'"), 'process-notification-outbox includes KITCHEN_OFFLINE in SMS_ORDER_EVENTS');
  assert(outboxProc.includes("const isBranchAlert = event.event_type === 'KITCHEN_OFFLINE'"), 'process-notification-outbox skips order lookup for KITCHEN_OFFLINE');

  console.log(`--- Prompt P5-3 Results: ${passed} Passed | ${failed} Failed ---`);
  return { passed, failed };
}
