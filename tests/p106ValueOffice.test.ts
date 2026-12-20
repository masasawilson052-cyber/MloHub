import assert from 'node:assert/strict';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export async function runP106ValueOfficeTests(): Promise<{ passed: number; failed: number }> {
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

  await check('P10-6: value meals i18n keys exist in EN and SW', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'valueMealsTitle',
      'valueMealsSubtitle',
      'valueMealBadge',
      'valueMealCapExceeded',
    ];
    for (const k of keys) {
      assert(typeof DISCOVERY_EN[k] === 'string' && DISCOVERY_EN[k].length > 0, `Missing EN key: ${k}`);
      assert(typeof DISCOVERY_SW[k] === 'string' && DISCOVERY_SW[k].length > 0, `Missing SW key: ${k}`);
    }
  });

  return { passed, failed };
}
