import assert from 'node:assert/strict';
import { buildCommissionInvoiceHtml, CommissionInvoiceRecord, computeVatTzs } from '../utils/commissionInvoiceHtml';
import { buildDailyMoneySummaryCsv, buildReceivablesAgeingCsv } from '../utils/financeReportCsv';

// 1. VAT round-half-up matches Postgres _compute_vat_tzs on odd amounts
assert.equal(computeVatTzs(1001, 1800, true), 153);
assert.equal(computeVatTzs(1001, 1800, false), 180);
assert.equal(computeVatTzs(5555, 1800, true), 847);
assert.equal(computeVatTzs(5555, 1800, false), 1000);
assert.equal(computeVatTzs(500, 1800, true), 76);
assert.equal(computeVatTzs(0, 1800, true), 0);

// 2. Bilingual invoice HTML shows "Not VAT registered" / "Haijasajiliwa kwa VAT" when off
const sampleInv: CommissionInvoiceRecord = {
  id: 'inv-1',
  document_type: 'INVOICE',
  invoice_number: 'INV-2026-000001',
  original_invoice_id: null,
  restaurant_id: 'rest-1',
  period_start: '2026-10-01T00:00:00+03:00',
  period_end: '2026-11-01T00:00:00+03:00',
  platform_name: '',
  platform_address: '',
  platform_tin: null,
  vat_registered: false,
  vat_number: null,
  vat_rate_bps: 0,
  vat_prices_inclusive: true,
  restaurant_name: 'Mama Amina Lishe',
  restaurant_address: 'Sinza, Dar es Salaam',
  restaurant_tin: '123-456-789',
  line_items: [
    { dining_option: 'Delivery', is_cash: false, rate_bps: 1000, order_count: 2, commission_tzs: 1500, deducted_from_payouts: true },
    { dining_option: 'Delivery', is_cash: true, rate_bps: 1000, order_count: 1, commission_tzs: 800, cash_service_fee_tzs: 500, deducted_from_payouts: false },
  ],
  online_order_count: 2,
  cash_order_count: 1,
  online_commission_tzs: 1500,
  cash_commission_tzs: 800,
  cash_service_fee_tzs: 500,
  commission_vat_tzs: 0,
  amount_netted_tzs: 1500,
  gross_receivable_due_tzs: 1300,
  amount_paid_tzs: 500,
  balance_due_tzs: 800,
  status: 'PARTIALLY_PAID',
  notes: null,
  issued_at: '2026-11-01T03:00:00+03:00',
};

const htmlEn = buildCommissionInvoiceHtml(sampleInv, 'en');
assert.ok(htmlEn.includes('Not VAT registered'));
assert.ok(htmlEn.includes('Deducted from your payouts'));
assert.ok(htmlEn.includes('INV-2026-000001'));

const htmlSw = buildCommissionInvoiceHtml(sampleInv, 'sw');
assert.ok(htmlSw.includes('Haijasajiliwa kwa VAT'));
assert.ok(htmlSw.includes('Imekatwa kwenye malipo yako'));

// 3. Report CSV exports escape formula injection
const recCsv = buildReceivablesAgeingCsv([
  { restaurant_id: 'r1', restaurant_name: '=MALICIOUS()', owed_tzs: 800, age_days: 12, oldest_debit_at: '2026-10-15' },
]);
assert.ok(recCsv.includes("'=MALICIOUS()"));

const dailyCsv = buildDailyMoneySummaryCsv([
  { day_eat: '2026-10-15', online_collected_tzs: 18000, cash_fees_billed_tzs: 1300, commission_and_fees_tzs: 2800, refunds_tzs: 0, payouts_tzs: 0, vat_net_tzs: 0 },
]);
assert.ok(dailyCsv.includes('2026-10-15,18000,1300,2800,0,0,0'));

console.log('PASS: p45InvoicingAndReports.test.ts (3/3 assertion groups passed)');
