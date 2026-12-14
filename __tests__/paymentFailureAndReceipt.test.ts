import { mapProviderFailure, getUssdFallbackText } from '../utils/paymentFailureMap';
import { buildReceiptHtml, CustomerReceiptRecord } from '../utils/receiptHtml';

describe('paymentFailureMap & receiptHtml (P4-3)', () => {
  it('maps all 6 known Selcom/network failure patterns and falls back honestly to UNKNOWN', () => {
    expect(mapProviderFailure('FAILED', 'Insufficient balance in wallet').category).toBe('INSUFFICIENT_FUNDS');
    expect(mapProviderFailure('FAILED', 'Invalid PIN entered').category).toBe('WRONG_PIN');
    expect(mapProviderFailure('FAILED', 'USSD prompt timeout expired').category).toBe('TIMEOUT_NO_RESPONSE');
    expect(mapProviderFailure('CANCELLED', 'Declined by user').category).toBe('USER_CANCELLED');
    expect(mapProviderFailure('FAILED', 'Network temporarily busy 503').category).toBe('NETWORK_BUSY');
    expect(mapProviderFailure('FAILED', 'Daily transaction limit exceeded').category).toBe('LIMIT_REACHED');

    const unknown = mapProviderFailure('FAILED', 'Opaque vendor error 9999');
    expect(unknown.category).toBe('UNKNOWN');
    expect(unknown.primaryAction).toBe('CHECK_STATUS');
  });

  it('returns per-network USSD fallback text in EN and SW', () => {
    expect(getUssdFallbackText('MPESA', 'en')).toContain('*150*00#');
    expect(getUssdFallbackText('AIRTEL_MONEY', 'sw')).toContain('*150*60#');
    expect(getUssdFallbackText('MIXX_BY_YAS', 'en')).toContain('*150*01#');
    expect(getUssdFallbackText('HALOPESA', 'sw')).toContain('*150*88#');
  });

  it('renders bilingual Payment receipt HTML with not-tax-invoice notice, TINs, service fee line, and masked phone', () => {
    const receipt: CustomerReceiptRecord = {
      id: 'rcpt-1',
      receipt_number: 'MLO-2026-000042',
      receipt_year: 2026,
      payment_id: 'pay_1',
      order_id: 'ord_1',
      restaurant_name: 'Mama Amina Lishe',
      restaurant_tin: '123-456-789',
      platform_name: 'MloHub Tanzania Ltd',
      platform_tin: '999-888-777',
      items_snapshot: [{ name: 'Pilau Nyama', quantity: 2, unit_price_tzs: 10000, total_price_tzs: 20000 }],
      subtotal_tzs: 20000,
      delivery_fee_tzs: 2500,
      service_fee_tzs: 1000,
      total_tzs: 23500,
      currency: 'TZS',
      payment_method: 'MPESA',
      masked_payer_phone: '+255 712 *** 678',
      provider_reference: 'SEL-998877',
      is_tax_invoice: false,
      issued_at: '2026-12-14T10:15:00Z',
    };

    const htmlEn = buildReceiptHtml(receipt, 'en');
    expect(htmlEn).toContain('Payment receipt');
    expect(htmlEn).toContain('This is not a tax invoice');
    expect(htmlEn).toContain('MLO-2026-000042');
    expect(htmlEn).toContain('Mama Amina Lishe');
    expect(htmlEn).toContain('TIN: 123-456-789');
    expect(htmlEn).toContain('MloHub service fee');
    expect(htmlEn).toContain('TIN: 999-888-777');
    expect(htmlEn).toContain('+255 712 *** 678');
    expect(htmlEn).toContain('SEL-998877');

    const htmlSw = buildReceiptHtml(receipt, 'sw');
    expect(htmlSw).toContain('Risiti ya malipo');
    expect(htmlSw).toContain('Hii si ankara ya kodi');
    expect(htmlSw).toContain('Ada ya huduma ya MloHub');
  });
});
