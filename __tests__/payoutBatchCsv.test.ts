import assert from 'node:assert/strict';
import {
  mapPayoutErrorToI18nKey,
  parseReconciliationStatementCsv,
  RECONCILIATION_ROW_KEYS,
  safeCsvCell,
} from '../utils/payoutBatchCsv';

// 1. Escapes formula injection characters (=, +, -, @)
assert.equal(safeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
assert.equal(safeCsvCell('+255712345678'), "'+255712345678");
assert.equal(safeCsvCell('-100'), "'-100");
assert.equal(safeCsvCell('@cmd'), "'@cmd");
assert.equal(safeCsvCell('Mama Amina, Ltd'), '"Mama Amina, Ltd"');
assert.equal(safeCsvCell('Normal Name'), 'Normal Name');

// 2. Parses provider statement CSV rows cleanly and matches SQL RPC jsonb_to_recordset contract
const csv = [
  'reference,amount_tzs,status,narration',
  'SELCOM-MAN-001,45000,SUCCESS,Payout batch Alpha',
  'BANK-FEE-01,"1,500",DEBIT,Monthly account fee',
  'INVALID-ROW,0,FAILED,Ignored zero',
].join('\n');

const rows = parseReconciliationStatementCsv(csv);
assert.deepEqual(rows, [
  { reference: 'SELCOM-MAN-001', amount_tzs: 45000, status: 'SUCCESS', narration: 'Payout batch Alpha' },
  { reference: 'BANK-FEE-01', amount_tzs: 1500, status: 'DEBIT', narration: 'Monthly account fee' },
]);

// 3. Exact key contract match with import_payout_reconciliation_csv_secure:
//    r(reference TEXT, amount_tzs BIGINT, status TEXT, narration TEXT)
for (const row of rows) {
  assert.deepEqual(Object.keys(row).sort(), [...RECONCILIATION_ROW_KEYS]);
}

// 4. Returns empty array when required columns are missing
assert.deepEqual(parseReconciliationStatementCsv('foo,bar\n1,2'), []);

// 5. Maps stable server error codes to i18n keys
assert.equal(mapPayoutErrorToI18nKey('409 DEST_ON_HOLD: ...'), 'admin.moneyOut.err.destOnHold');
assert.equal(mapPayoutErrorToI18nKey('409 DEST_NAME_UNVERIFIED: ...'), 'admin.moneyOut.err.destNameUnverified');
assert.equal(mapPayoutErrorToI18nKey('409 DEST_NOT_VERIFIED: ...'), 'admin.moneyOut.err.destNotVerified');
assert.equal(mapPayoutErrorToI18nKey('403 DAILY_LIMIT: ...'), 'admin.moneyOut.err.dailyLimit');
assert.equal(mapPayoutErrorToI18nKey('403 SINGLE_LIMIT: ...'), 'admin.moneyOut.err.singleLimit');
assert.equal(mapPayoutErrorToI18nKey('423 PAYOUTS_PAUSED: ...'), 'admin.moneyOut.err.payoutsPaused');
assert.equal(mapPayoutErrorToI18nKey('Something unrelated'), null);

console.log('PASS: payoutBatchCsv.test.ts (5/5 assertion groups passed)');
