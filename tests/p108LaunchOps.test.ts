import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SUPPORT_FIRST_RESPONSE_TARGET_MINUTES, SUPPORT_MACROS } from '../config/supportMacros';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export async function runP108LaunchOpsTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(label: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${label}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${label}:`, err instanceof Error ? err.message : err);
      failed++;
    }
  }

  await check('P10-8: 15 bilingual support macros exist with 5-minute first-response SLA', () => {
    assert(SUPPORT_MACROS.length >= 15, `Expected >= 15 macros, got ${SUPPORT_MACROS.length}`);
    assert.equal(SUPPORT_FIRST_RESPONSE_TARGET_MINUTES, 5);
    for (const m of SUPPORT_MACROS) {
      assert(m.titleEn.length > 0 && m.titleSw.length > 0, `Missing title for ${m.id}`);
      assert(m.bodyEn.length > 0 && m.bodySw.length > 0, `Missing body for ${m.id}`);
      assert.equal(m.firstResponseTargetMinutes, 5);
    }
  });

  await check('P10-8: /status and closed-zone i18n keys exist in EN and SW', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'statusPageTitle',
      'statusPageSubtitle',
      'statusIncidentsTitle',
      'statusNoIncidents',
      'statusServicesTitle',
      'launchZoneComingSoonTitle',
      'launchZoneComingSoonBody',
      'launchZoneNotifyMeBtn',
      'launchZoneBlockedError',
    ];
    for (const k of keys) {
      assert(typeof DISCOVERY_EN[k] === 'string' && DISCOVERY_EN[k].length > 0, `Missing EN key: ${k}`);
      assert(typeof DISCOVERY_SW[k] === 'string' && DISCOVERY_SW[k].length > 0, `Missing SW key: ${k}`);
    }
  });

  await check('P10-8: docs/launch-playbook.md covers rota, 72h checklist, rollback, and 10->50->100% >99.5% gate', () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../docs/launch-playbook.md'), 'utf8');
    assert(doc.includes('Two People Per Shift'));
    assert(doc.includes('72-Hour Launch Watch Checklist'));
    assert(doc.includes('eas update:rollback'));
    assert(doc.includes('10%') && doc.includes('50%') && doc.includes('100%'));
    assert(doc.includes('99.5%'));
  });

  return { passed, failed };
}
