import * as fs from 'fs';
import * as path from 'path';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/translate';
import { escapeCsvCell, buildAuditLogsCsv } from '../utils/auditCsv';

export function runP55ScaleAuditAlertsSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      passed++;
    } else {
      failed++;
      console.error(`  FAIL [P5-5]: ${label}`);
    }
  };

  console.log('\n--- Running Prompt P5-5: Scale, Audit Viewer & Staff Alerts Suite ---');

  // 1. i18n parity
  const enKeys = Object.keys(AREA_TRANSLATIONS_EN).filter(
    (k) => k.startsWith('admin.audit.') || k.startsWith('admin.staffAlerts.') || k.startsWith('admin.pagination.'),
  );
  assert(enKeys.length >= 20, `scaleAuditAlerts EN keys present (${enKeys.length})`);
  const missingSw = enKeys.filter((k) => !AREA_TRANSLATIONS_SW[k] || AREA_TRANSLATIONS_SW[k].trim().length === 0);
  assert(missingSw.length === 0, `scaleAuditAlerts SW parity (missing: ${missingSw.join(', ')})`);

  // 2. CSV formula injection & quoting
  assert(escapeCsvCell('=CMD()') === "'=CMD()", 'escapeCsvCell prefixes =');
  assert(escapeCsvCell('+1234') === "'+1234", 'escapeCsvCell prefixes +');
  assert(escapeCsvCell('-SUM(A1)') === "'-SUM(A1)", 'escapeCsvCell prefixes -');
  assert(escapeCsvCell('@evil') === "'@evil", 'escapeCsvCell prefixes @');
  assert(escapeCsvCell('a,b') === '"a,b"', 'escapeCsvCell quotes comma');
  assert(escapeCsvCell('say "hi"') === '"say ""hi"""', 'escapeCsvCell doubles quotes');

  const csv = buildAuditLogsCsv([
    {
      id: 'a1',
      created_at: '2026-12-10T10:00:00Z',
      admin_user_id: 'u1',
      admin_name: 'Staff',
      action: 'SUSPEND_USER',
      target_type: 'USER',
      target_id: 'c1',
      reason: '=HYPERLINK("bad")',
    },
  ]);
  assert(csv.includes("'=HYPERLINK("), 'buildAuditLogsCsv protects formula in reason column');

  // 3. Staging-only seed safety guard
  const seedScript = fs.readFileSync(path.join(process.cwd(), 'scripts', 'seed-staging-scale.ts'), 'utf8');
  assert(
    seedScript.includes('kjyclojgzeepxksjyzuq') &&
      seedScript.includes('rrebkpeumvqffuwtqvje') &&
      seedScript.includes('--confirm-staging'),
    'seed-staging-scale.ts enforces staging ref and --confirm-staging',
  );

  // 4. Repository & hook pagination wiring (behavioural check on source contracts)
  const tabHook = fs.readFileSync(path.join(process.cwd(), 'hooks', 'admin', 'useAdminTabData.ts'), 'utf8');
  assert(
    tabHook.includes('fetchApplicationsPage({ page: 1, pageSize: 25 })') &&
      tabHook.includes('fetchDataReportsPage({ page: 1, pageSize: 25 })') &&
      tabHook.includes('fetchProfilesPage({ page: 1, pageSize: 25 })') &&
      tabHook.includes('fetchAuditLogsPage({ page: 1, pageSize: 25 })'),
    'useAdminTabData uses paginated RPCs with page=1, pageSize=25',
  );

  const refundsPanel = fs.readFileSync(
    path.join(process.cwd(), 'components', 'admin', 'refunds', 'RefundsManagePanel.tsx'),
    'utf8',
  );
  assert(
    refundsPanel.includes('RefundsRepository.listAdminPage') &&
      refundsPanel.includes('DisputesRepository.listAdminPage'),
    'RefundsManagePanel uses paginated listAdminPage',
  );

  console.log(`Prompt P5-5 Suite: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
