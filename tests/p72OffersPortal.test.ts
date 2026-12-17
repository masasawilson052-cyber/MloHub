import assert from 'node:assert';
import { computeOfferExample } from '../utils/offerExampleCalc';
import { createTestHarness, SuiteResult } from './harness';

export function runP72OffersPortalTests(): SuiteResult {
  const h = createTestHarness('Prompt P7-2: Offer Example Calculation & Preview Parity');

  h.test('Spend 15,000 save 2,000 computes 800 bps commission on 13,000', () => {
    const spendSave = computeOfferExample({
      sampleSubtotalTzs: 15000,
      kind: 'SPEND_X_SAVE_Y',
      minSubtotalTzs: 15000,
      discountFixedTzs: 2000,
      commissionBps: 800,
    });
    assert.strictEqual(spendSave.customerSavesTzs, 2000);
    assert.strictEqual(spendSave.restaurantReceivesBeforeCommissionTzs, 13000);
    assert.strictEqual(spendSave.commissionTzs, 1040);
    assert.strictEqual(spendSave.netReceiveTzs, 11960);
  });

  h.test('Below minimum subtotal yields 0 saving', () => {
    const belowMin = computeOfferExample({
      sampleSubtotalTzs: 10000,
      kind: 'SPEND_X_SAVE_Y',
      minSubtotalTzs: 15000,
      discountFixedTzs: 2000,
      commissionBps: 800,
    });
    assert.strictEqual(belowMin.customerSavesTzs, 0);
    assert.strictEqual(belowMin.restaurantReceivesBeforeCommissionTzs, 10000);
  });

  h.test('Dish deal 20% off 15,000 computes 500 bps commission on 12,000', () => {
    const dishDeal = computeOfferExample({
      sampleSubtotalTzs: 15000,
      kind: 'DISH_DEAL',
      discountPercent: 20,
      commissionBps: 500,
    });
    assert.strictEqual(dishDeal.customerSavesTzs, 3000);
    assert.strictEqual(dishDeal.restaurantReceivesBeforeCommissionTzs, 12000);
    assert.strictEqual(dishDeal.commissionTzs, 600);
    assert.strictEqual(dishDeal.netReceiveTzs, 11400);
  });

  return h.summary();
}

if (require.main === module) {
  runP72OffersPortalTests();
}
