import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COMMON_EN } from '../i18n/areas/common.en';
import { COMMON_SW } from '../i18n/areas/common.sw';

export async function runP97PilotAndMaestroTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P9-7: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P9-7: ${name}:`, err);
      failed++;
    }
  };

  await check('Maestro flow YAML files exist for order handoff, version gate, language switch, and back button', () => {
    const dir = path.join(process.cwd(), 'tests', 'maestro');
    const expected = [
      '01_customer_order_handoff.yaml',
      '02_version_gate_block.yaml',
      '03_language_switch.yaml',
      '04_back_button_sheets.yaml',
    ];
    for (const f of expected) {
      const full = path.join(dir, f);
      assert(fs.existsSync(full), `Missing Maestro flow ${f}`);
      const content = fs.readFileSync(full, 'utf8');
      assert(content.includes('appId:'), `${f} missing appId`);
    }
  });

  await check('pilot kit docs exist and testers.md has >= 12 testers with zero phone numbers', () => {
    const pilotDir = path.join(process.cwd(), 'docs', 'pilot');
    for (const f of [
      'kitchen-training-sw.md',
      'delivery-training-sw.md',
      'daily-checklist.md',
      'restaurant-poster-a5.html',
      'testers.md',
    ]) {
      assert(fs.existsSync(path.join(pilotDir, f)), `Missing pilot doc ${f}`);
    }
    const testers = fs.readFileSync(path.join(pilotDir, 'testers.md'), 'utf8');
    const rows = testers.split('\n').filter((l) => /^\|\s*\d+\s*\|/.test(l));
    assert(rows.length >= 12, `Expected >= 12 testers, got ${rows.length}`);
    assert(!/\+255|\b07\d{8}\b/.test(testers), 'testers.md must not contain phone numbers');
  });

  await check('all P9-7 pilot dashboard and feedback i18n keys exist in EN and SW', () => {
    const enKeys = Object.keys(COMMON_EN).filter(
      (k) => k.startsWith('admin.pilot.') || k.startsWith('pilotFeedback.')
    );
    assert(enKeys.length >= 18, 'Expected at least 18 P9-7 i18n keys');
    for (const k of enKeys) {
      assert(COMMON_SW[k], `Missing SW translation for ${k}`);
    }
  });

  return { passed, failed };
}
