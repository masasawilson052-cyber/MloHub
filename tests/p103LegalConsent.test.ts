import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MERCHANT_AGREEMENT_SECTIONS,
  MERCHANT_AGREEMENT_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
} from '../constants/legalDocs';
import { translate } from '../i18n/translate';

export async function runP103LegalConsentTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] P10-3: ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] P10-3: ${name}:`, err);
    }
  }

  await check('legalDocs defines versioned Terms, Privacy, and Merchant Agreement (8% delivery, 5% takeaway)', () => {
    assert(TERMS_VERSION.length > 0);
    assert(PRIVACY_POLICY_VERSION.length > 0);
    assert(MERCHANT_AGREEMENT_VERSION.length > 0);
    const body = MERCHANT_AGREEMENT_SECTIONS.map(
      (s) => `${s.headingEn} ${s.headingSw} ${s.bodyEn} ${s.bodySw}`
    ).join(' ');
    assert.match(body, /8%/);
    assert.match(body, /5%/);
    assert.match(body, /PDPA/i);
  });

  await check('P10-3 legal, merchant grace banner, and rate-limit i18n keys exist in EN and SW', () => {
    for (const key of [
      'legal.signup.acceptPrefix',
      'legal.signup.termsLink',
      'legal.signup.privacyLink',
      'legal.notice.title',
      'legal.notice.acceptBtn',
      'legal.merchant.title',
      'legal.merchant.graceBanner',
      'legal.merchant.acceptBtn',
      'legal.export.rateLimited',
    ]) {
      const en = translate(key, 'en');
      const sw = translate(key, 'sw');
      assert(en && en !== key, `Missing EN key: ${key}`);
      assert(sw && sw !== key, `Missing SW key: ${key}`);
    }
  });

  await check('docs/pdpc-pack.md exists with processors, cross-border status, breach runbook, and DPO placeholder', () => {
    const docPath = path.resolve(__dirname, '../docs/pdpc-pack.md');
    assert(fs.existsSync(docPath), 'docs/pdpc-pack.md missing');
    const content = fs.readFileSync(docPath, 'utf8');
    for (const term of ['Supabase', 'Sentry', 'Expo', 'Selcom', 'PDPC', 'DPO_NAME_PLACEHOLDER']) {
      assert(content.includes(term), `docs/pdpc-pack.md missing ${term}`);
    }
    assert(!fs.existsSync(path.resolve(__dirname, '../services/clientErrorLogger.ts')), 'clientErrorLogger.ts should be retired');
  });

  return { passed, failed };
}
