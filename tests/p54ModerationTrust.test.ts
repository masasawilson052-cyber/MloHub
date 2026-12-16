import * as fs from 'fs';
import * as path from 'path';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/translate';
import { ADMIN_NAV_ITEMS, VALID_ADMIN_TABS } from '../components/admin/adminNavConfig';

export function runP54ModerationTrustSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      passed++;
    } else {
      failed++;
      console.error(`  FAIL [P5-4]: ${label}`);
    }
  };

  console.log('\n--- Running Prompt P5-4: 360 Views, Moderation & Trust Signals Suite ---');

  // 1. i18n parity
  const enKeys = Object.keys(AREA_TRANSLATIONS_EN).filter(
    (k) =>
      k.startsWith('admin.three60.') ||
      k.startsWith('admin.moderation.') ||
      k.startsWith('admin.trust.') ||
      k === 'admin.nav.moderation' ||
      k === 'admin.nav.trustSignals',
  );
  assert(enKeys.length >= 40, `three60Moderation EN keys present (${enKeys.length})`);
  const missingSw = enKeys.filter((k) => !AREA_TRANSLATIONS_SW[k] || AREA_TRANSLATIONS_SW[k].trim().length === 0);
  assert(missingSw.length === 0, `three60Moderation SW parity (missing: ${missingSw.join(', ')})`);

  // 2. Navigation & permissions
  assert(VALID_ADMIN_TABS.includes('MODERATION'), 'MODERATION tab registered');
  assert(VALID_ADMIN_TABS.includes('TRUST_SIGNALS'), 'TRUST_SIGNALS tab registered');
  const modNav = ADMIN_NAV_ITEMS.find((i) => i.id === 'MODERATION');
  const trustNav = ADMIN_NAV_ITEMS.find((i) => i.id === 'TRUST_SIGNALS');
  assert(modNav?.requiredPermission === 'moderation.act', 'MODERATION requires moderation.act');
  assert(trustNav?.requiredPermission === 'support.view', 'TRUST_SIGNALS requires support.view');

  // 3. Repository RPC contracts
  const repo = fs.readFileSync(path.join(process.cwd(), 'repositories', 'admin360Moderation.repository.ts'), 'utf8');
  for (const rpcName of [
    'get_admin_customer_360',
    'reveal_customer_360_pii_secure',
    'suspend_user_profile_secure',
    'block_customer_cash_secure',
    'add_360_internal_note_secure',
    'get_admin_restaurant_360',
    'log_restaurant_document_access_secure',
    'reactivate_restaurant_secure',
    'suspend_restaurant_secure',
    'get_admin_moderation_queue',
    'moderate_review_secure',
    'moderate_review_reply_secure',
    'get_admin_trust_signals',
  ]) {
    assert(repo.includes(rpcName), `repository calls ${rpcName}`);
  }

  // 4. PDPC compliance doc
  const pdpc = fs.readFileSync(path.join(process.cwd(), 'docs', 'pdpc-compliance.md'), 'utf8');
  assert(pdpc.includes('admin_internal_notes') && pdpc.includes('PDPC'), 'PDPC compliance doc covers admin_internal_notes');

  console.log(`Prompt P5-4 Suite: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
