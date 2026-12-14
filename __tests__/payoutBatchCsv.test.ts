import assert from 'node:assert/strict';
import { parseReconciliationStatementCsv, safeCsvCell } from '../utils/payoutBatchCsv';

// 1. Escapes formula injection characters (=, +, -, @)
assert.equal(safeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
assert.equal(safeCsvCell('+255712345678'), "'+255712345678");
assert.equal(safeCsvCell('-100'), "'-100");
assert.equal(safeCsvCell('@cmd'), "'@cmd");
assert.equal(safeCsvCell('Mama Amina, Ltd'), '"Mama Amina, Ltd"');
assert.equal(safeCsvCell('Normal Name'), 'Normal Name');

// 2. Parses provider statement CSV rows cleanly
const csv = [
  'reference,amount_tzs,status',
  'SELCOM-MAN-001,45000,SUCCESS',
  'BANK-FEE-01,"1,500",DEBIT',
  'INVALID-ROW,0,FAILED',
].join('\n');

const rows = parseReconciliationStatementCsv(csv);
assert.deepEqual(rows, [
  { reference: 'SELCOM-MAN-001', amount_tzs: 45000, status: 'SUCCESS' },
  { reference: 'BANK-FEE-01', amount_tzs: 1500, status: 'DEBIT' },
]);

// 3. Returns empty array when required columns are missing
assert.deepEqual(parseReconciliationStatementCsv('foo,bar\n1,2'), []);

console.log('PASS: payoutBatchCsv.test.ts (3/3 assertions passed)');
