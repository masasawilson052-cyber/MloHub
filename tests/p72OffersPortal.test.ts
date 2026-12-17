import assert from 'node:assert';
import { computeOfferExample } from '../utils/offerExampleCalc';

export function runP72OffersPortalTests() {
  console.log('\n--- Prompt P7-2: Offer Example Calculation & Preview Parity ---');

  // Spend 15,000 save 2,000 (8% = 800 bps commission on 13,000 = 1,040)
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

  // Below minimum -> 0 saved
  const belowMin = computeOfferExample({
    sampleSubtotalTzs: 10000,
    kind: 'SPEND_X_SAVE_Y',
    minSubtotalTzs: 15000,
    discountFixedTzs: 2000,
    commissionBps: 800,
  });
  assert.strictEqual(belowMin.customerSavesTzs, 0);
  assert.strictEqual(belowMin.restaurantReceivesBeforeCommissionTzs, 10000);

  // Dish deal 20% off 15,000 = 3,000 saved; commission on 12,000 (500 bps Takeaway) = 600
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

  console.log('Prompt P7-2 Suite: 3 passed, 0 failed.');
}

if (require.main === module) {
  runP72OffersPortalTests();
}
