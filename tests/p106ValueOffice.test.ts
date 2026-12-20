import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import { buildCompanyInvoiceHtml } from '../utils/companyInvoice';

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

  await check('P10-6: value meals, office lunch, and company billing i18n keys exist in EN and SW', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'valueMealsTitle',
      'valueMealsSubtitle',
      'valueMealBadge',
      'valueMealCapExceeded',
      'officeLunchTitle',
      'officeLunchSubtitle',
      'officeLunchJoin',
      'officeLunchCutoffLabel',
      'officeLunchDeliveryLabel',
      'officeLunchSharedFee',
      'officeLunchCutoffPassed',
      'companyBillingTitle',
      'companyBillingTin',
      'companyBillingMonthlyLimit',
      'companyBillingSpent',
      'companyBillingRemaining',
      'companyBillingLimitExceeded',
      'companyBillingInvoiceTitle',
      'companyBillingDownloadInvoice',
    ];
    for (const k of keys) {
      assert(typeof DISCOVERY_EN[k] === 'string' && DISCOVERY_EN[k].length > 0, `Missing EN key: ${k}`);
      assert(typeof DISCOVERY_SW[k] === 'string' && DISCOVERY_SW[k].length > 0, `Missing SW key: ${k}`);
    }
  });

  await check('P10-6: buildCompanyInvoiceHtml renders TIN, invoice number, period, and remaining limit', () => {
    const html = buildCompanyInvoiceHtml(
      {
        company_id: 'comp-1',
        name: 'Kariakoo Logistics Ltd',
        tin: '100-200-300',
        billing_email: 'accounts@kl.co.tz',
        status: 'APPROVED',
        monthly_limit_tzs: 500000,
        period_month: '2026-12',
        invoice_number: 'INV-COMP-202612-ABCDEF',
        total_orders: 1,
        total_spent_tzs: 6000,
        remaining_limit_tzs: 494000,
        orders: [
          {
            order_id: 'ord_1',
            order_number: 'MLO-261220-001',
            user_id: 'user-1',
            total_tzs: 6000,
            status: 'COMPLETED',
            created_at: '2026-12-20T12:00:00Z',
          },
        ],
      },
      {
        title: DISCOVERY_EN.companyBillingInvoiceTitle,
        tinLabel: DISCOVERY_EN.companyBillingTin,
        monthlyLimitLabel: DISCOVERY_EN.companyBillingMonthlyLimit,
        spentLabel: DISCOVERY_EN.companyBillingSpent,
        remainingLabel: DISCOVERY_EN.companyBillingRemaining,
      }
    );
    assert(html.includes('Kariakoo Logistics Ltd'));
    assert(html.includes('100-200-300'));
    assert(html.includes('INV-COMP-202612-ABCDEF'));
    assert(html.includes('MLO-261220-001'));
    assert(html.includes('494,000'));
  });

  await check('P10-6: orders.repository passes officeGroupOrderId and companyId to create_order_secure', () => {
    const repoSrc = fs.readFileSync(path.resolve(__dirname, '../repositories/orders.repository.ts'), 'utf8');
    assert(repoSrc.includes('p_office_group_order_id'), 'Missing p_office_group_order_id');
    assert(repoSrc.includes('p_company_id'), 'Missing p_company_id');
  });

  return { passed, failed };
}
