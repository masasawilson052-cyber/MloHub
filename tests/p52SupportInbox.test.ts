import * as fs from 'fs';
import * as path from 'path';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/translate';
import { ADMIN_NAV_ITEMS } from '../components/admin/adminNavConfig';

export function runP52SupportInboxSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      passed++;
    } else {
      failed++;
      console.error(`  FAIL [P5-2]: ${label}`);
    }
  };

  console.log('\n--- Running Prompt P5-2: Unified Support Inbox & Self-Help Suite ---');

  const enKeys = Object.keys(AREA_TRANSLATIONS_EN).filter(
    (k) => k.startsWith('admin.supportInbox.') || k.startsWith('support.selfHelp.') || k === 'admin.nav.supportInbox'
  );
  assert(enKeys.length >= 45, `supportInbox EN keys present (${enKeys.length})`);
  const missingSw = enKeys.filter((k) => !AREA_TRANSLATIONS_SW[k] || AREA_TRANSLATIONS_SW[k].trim().length === 0);
  assert(missingSw.length === 0, `supportInbox SW parity (missing: ${missingSw.join(', ')})`);

  const navItem = ADMIN_NAV_ITEMS.find((item) => item.id === 'SUPPORT_INBOX');
  assert(Boolean(navItem), 'SUPPORT_INBOX nav item exists in ADMIN_NAV_ITEMS');
  assert(navItem?.requiredPermission === 'support.view', 'SUPPORT_INBOX requires support.view');

  const repoSrc = fs.readFileSync(path.join(process.cwd(), 'repositories', 'supportInbox.repository.ts'), 'utf8');
  assert(repoSrc.includes("supabase.rpc('request_refund_admin_secure'"), 'repository calls request_refund_admin_secure');
  assert(repoSrc.includes('p_payment_id:') && repoSrc.includes('p_requested_amount_tzs:'), 'request_refund_admin_secure uses exact SQL param names');
  assert(repoSrc.includes("from('support-attachments')"), 'repository uses private support-attachments bucket');
  assert(repoSrc.includes('createSignedUrl'), 'repository uses signed URLs for support-attachments');

  const orderHelpSrc = fs.readFileSync(path.join(process.cwd(), 'components', 'orders', 'help', 'OrderHelpModal.tsx'), 'utf8');
  const portalHelpSrc = fs.readFileSync(path.join(process.cwd(), 'components', 'restaurant', 'sections', 'PortalHelpPanel.tsx'), 'utf8');
  assert(orderHelpSrc.includes('SupportSelfHelpSection'), 'OrderHelpModal embeds SupportSelfHelpSection');
  assert(portalHelpSrc.includes('SupportSelfHelpSection'), 'PortalHelpPanel embeds SupportSelfHelpSection');

  console.log(`--- Prompt P5-2 Results: ${passed} Passed | ${failed} Failed ---`);
  return { passed, failed };
}
