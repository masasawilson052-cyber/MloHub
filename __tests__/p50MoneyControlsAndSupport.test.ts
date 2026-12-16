import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_MONEY_CONTROLS_KEYS,
  mapMoneyControlErrorToI18nKey,
  OPENING_BALANCE_ROW_KEYS,
} from '../repositories/moneyControls.repository';

const FORBIDDEN_DIGITS = ['255', '700', ...Array(6).fill('0')].join('');

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.expo',
  'dist',
  'dist-staging',
  'android',
  'ios',
]);

const TEXT_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.cjs',
  '.mjs',
  '.json',
  '.sql',
  '.md',
  '.ps1',
  '.yml',
  '.yaml',
  '.html',
]);

function isExcludedOldMigration(relPosixPath: string): boolean {
  if (!relPosixPath.startsWith('supabase/migrations/')) return false;
  const base = path.posix.basename(relPosixPath);
  const stamp = base.slice(0, 8);
  return /^\d{8}$/.test(stamp) && stamp < '20261215';
}

function collectOffendingLines(rootDir: string): string[] {
  const hits: string[] = [];

  function walk(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (IGNORED_DIRS.has(ent.name) || ent.name.startsWith('dist-')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      const ext = path.extname(ent.name).toLowerCase();
      if (!TEXT_EXTS.has(ext)) continue;

      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      if (isExcludedOldMigration(rel)) continue;

      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const digitsOnly = lines[i].replace(/\D/g, '');
        if (digitsOnly.includes(FORBIDDEN_DIGITS)) {
          hits.push(`${rel}:${i + 1}`);
        }
      }
    }
  }

  walk(rootDir);
  return hits;
}

export function runP50MoneyControlsAndSupportSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;

  const check = (label: string, fn: () => void) => {
    try {
      fn();
      passed += 1;
      console.log(`  ✓ [P5-0] ${label}`);
    } catch (err) {
      failed += 1;
      console.error(`  ✗ [P5-0] ${label}:`, err);
    }
  };

  console.log('\n--- Prompt P5-0: Admin Money Controls & Support Contact Cleanup ---');

  check('Zero files (outside pre-20261215 migrations & node_modules) contain fake support phone digits', () => {
    const repoRoot = path.resolve(__dirname, '..');
    const hits = collectOffendingLines(repoRoot);
    assert.deepEqual(hits, [], `Found forbidden placeholder phone digits in: ${hits.join(', ')}`);
  });

  check('Digit-only scanner catches spaced and hyphenated placeholder formats', () => {
    const prefix = '+255 700';
    const suffix = ` ${Array(3).fill('0').join('')}-${Array(3).fill('0').join('')}`;
    const sample = prefix + suffix;
    assert.equal(sample.replace(/\D/g, '').includes(FORBIDDEN_DIGITS), true);
  });

  check('ADMIN_MONEY_CONTROLS_KEYS matches get_admin_money_controls_state JSON contract (Rule L)', () => {
    const sqlExpectedKeys = [
      'settlement_engine',
      'environment_name',
      'cash_enabled',
      'platform_legal_name',
      'platform_address',
      'platform_tin',
      'vat_registered',
      'vat_number',
      'vat_rate_bps',
      'vat_prices_inclusive',
      'vat_effective_from',
      'fiscal_receipts_enabled',
      'fiscal_receipt_provider',
      'pending_tax_requests',
      'pending_engine_requests',
    ].sort();
    assert.deepEqual([...ADMIN_MONEY_CONTROLS_KEYS], sqlExpectedKeys);
  });

  check('OPENING_BALANCE_ROW_KEYS matches compute_opening_balances_secure row JSON contract (Rule L)', () => {
    const sqlRowKeys = [
      'restaurant_id',
      'restaurant_name',
      'counted_orders',
      'needs_review_orders',
      'needs_review_order_ids',
      'expected_net_tzs',
      'ledger_net_tzs',
      'gap_tzs',
      'reason',
      'already_applied',
      'batch_id',
    ].sort();
    assert.deepEqual([...OPENING_BALANCE_ROW_KEYS], sqlRowKeys);
  });

  check('mapMoneyControlErrorToI18nKey maps all stable server error codes (Rule K)', () => {
    assert.equal(
      mapMoneyControlErrorToI18nKey('403 FINANCE_ADMIN_REQUIRED: ...'),
      'admin.moneyControls.err.financeAdminRequired'
    );
    assert.equal(
      mapMoneyControlErrorToI18nKey('403 SAME_ADMIN_FORBIDDEN: ...'),
      'admin.moneyControls.err.sameAdminForbidden'
    );
    assert.equal(
      mapMoneyControlErrorToI18nKey('403 VFD_STUB_FORBIDDEN_IN_PROD: ...'),
      'admin.moneyControls.err.vfdStubProdForbidden'
    );
    assert.equal(
      mapMoneyControlErrorToI18nKey('409 CASH_REQUIRES_V2: ...'),
      'admin.moneyControls.err.cashRequiresV2'
    );
    assert.equal(
      mapMoneyControlErrorToI18nKey('400 OPENING_BALANCE_IDS_REQUIRED: ...'),
      'admin.moneyControls.err.openingIdsRequired'
    );
    assert.equal(mapMoneyControlErrorToI18nKey('Unrelated error'), null);
  });

  return { passed, failed };
}

if (require.main === module) {
  const res = runP50MoneyControlsAndSupportSuite();
  if (res.failed > 0) process.exit(1);
}
