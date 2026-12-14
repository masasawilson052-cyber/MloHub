import { buildMonthlyStatementHtml, getStatementEntryLabel } from '../utils/monthlyStatementHtml';

describe('monthlyStatementHtml', () => {
  const samplePage = {
    restaurant_id: 'demo_rest_sinza',
    currency: 'TZS',
    from_at: '2026-12-01T00:00:00Z',
    to_at: '2026-12-14T00:00:00Z',
    opening_balance_tzs: 10000,
    closing_balance_tzs: 25000,
    has_more: false,
    next_cursor_at: null,
    next_cursor_id: null,
    rows: [
      {
        id: 'row-1',
        occurred_at: '2026-12-02T10:00:00Z',
        entry_type: 'RESTAURANT_PAYABLE_CREDIT',
        account_type: 'RESTAURANT_PAYABLE',
        direction: 'CREDIT' as const,
        amount_tzs: 18000,
        signed_amount_tzs: 18000,
        running_balance_tzs: 28000,
        entity_type: 'ORDER',
        entity_id: 'ORD-1001',
        order_id: 'ORD-1001',
        reference_id: 'ORD-1001',
        description: null,
      },
      {
        id: 'row-2',
        occurred_at: '2026-12-03T11:00:00Z',
        entry_type: 'CASH_COMMISSION_DUE',
        account_type: 'RESTAURANT_RECEIVABLE',
        direction: 'DEBIT' as const,
        amount_tzs: 3000,
        signed_amount_tzs: -3000,
        running_balance_tzs: 25000,
        entity_type: 'ORDER',
        entity_id: 'ORD-1002',
        order_id: 'ORD-1002',
        reference_id: 'ORD-1002',
        description: null,
      },
    ],
  };

  it('builds bilingual English and Swahili printable HTML with exact balances', () => {
    const htmlEn = buildMonthlyStatementHtml({
      restaurantName: 'Mama Amina Lishe',
      statement: samplePage,
      rows: samplePage.rows,
      language: 'en',
    });
    expect(htmlEn).toContain('Ledger statement');
    expect(htmlEn).toContain('Mama Amina Lishe');
    expect(htmlEn).toContain('Opening balance');
    expect(htmlEn).toContain('TZS 10,000');
    expect(htmlEn).toContain('TZS 25,000');
    expect(htmlEn).toContain('+TZS 18,000');
    expect(htmlEn).toContain('-TZS 3,000');
    expect(htmlEn).toContain('ORD-1001');

    const htmlSw = buildMonthlyStatementHtml({
      restaurantName: 'Mama Amina Lishe',
      statement: samplePage,
      rows: samplePage.rows,
      language: 'sw',
    });
    expect(htmlSw).toContain('Taarifa ya leja');
    expect(htmlSw).toContain('Salio la kuanzia');
    expect(htmlSw).toContain('Mapato halisi ya oda');
    expect(htmlSw).toContain('Kamisheni ya oda za taslimu');
  });

  it('maps known entry types in both languages', () => {
    expect(getStatementEntryLabel('FINANCIAL_ADJUSTMENT', 'en')).toBe('Admin adjustment');
    expect(getStatementEntryLabel('FINANCIAL_ADJUSTMENT', 'sw')).toBe('Marekebisho ya msimamizi');
  });
});
