import assert from 'node:assert/strict';
import { TRUST_RULES } from '../config/trustRules';
import { portalEn } from '../i18n/portal.en';
import { portalSw } from '../i18n/portal.sw';

export async function runP107MerchantGrowthTests(): Promise<{ passed: number; failed: number }> {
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

  await check('P10-7: TRUST_RULES defines documented ranking weights summing to 1.0 and sponsored/kitchen caps', () => {
    const w = TRUST_RULES.RANKING_WEIGHTS;
    const sum = w.DISTANCE + w.RATING + w.ON_TIME_PREP + w.CONVERSION;
    assert(Math.abs(sum - 1.0) < 0.0001, `Ranking weights must sum to 1.0, got ${sum}`);
    assert.equal(TRUST_RULES.SPONSORED_RULES.MAX_PER_SCREEN, 2);
    assert.equal(TRUST_RULES.SPONSORED_RULES.MIN_RATING, 4.0);
    assert.equal(TRUST_RULES.SPONSORED_RULES.MIN_ACCEPTANCE_PCT, 85);
    assert.equal(TRUST_RULES.SPONSORED_RULES.LABEL_SW, 'Imedhaminiwa');
    assert.equal(TRUST_RULES.KITCHEN_TRUST_RULES.MAX_PHOTOS, 6);
    assert.equal(TRUST_RULES.KITCHEN_TRUST_RULES.VISIT_BADGE_SW, 'Tumetembelea');
  });

  await check('P10-7: Jiko Letu, sponsored, prep score, and growth dashboard i18n keys exist in EN and SW', () => {
    const keys: (keyof typeof portalEn)[] = [
      'portalJikoLetuTitle',
      'portalJikoLetuVisitedBadge',
      'portalJikoLetuLastVisit',
      'portalJikoLetuHygieneCheck',
      'portalJikoLetuMaxPhotos',
      'portalSponsoredTitle',
      'portalSponsoredBadge',
      'portalSponsoredEligibilityError',
      'portalGrowthTitle',
      'portalGrowthViews',
      'portalGrowthMenuViews',
      'portalGrowthConversion',
      'portalGrowthRepeatCustomers',
      'portalGrowthPrepScore',
      'portalGrowthMedianEta',
    ];
    for (const k of keys) {
      assert(typeof portalEn[k] === 'string' && portalEn[k].length > 0, `Missing EN key: ${k}`);
      assert(typeof portalSw[k] === 'string' && portalSw[k].length > 0, `Missing SW key: ${k}`);
    }
  });

  return { passed, failed };
}
