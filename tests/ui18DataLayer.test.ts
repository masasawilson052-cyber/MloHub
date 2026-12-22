import assert from 'node:assert/strict';
import {
  mapPaymentNumberRow,
  pickCheckoutPaymentNumber,
} from '../repositories/paymentNumbers.repository';
import { mapMyFavouritesResponse } from '../repositories/favourites.repository';

export async function runUi18DataLayerTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, fn: () => void) => {
    try {
      fn();
      console.log(`  [PASS] ${name}`);
      passed += 1;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  [FAIL] ${name}: ${msg}`);
      failed += 1;
    }
  };

  check('UI-18: mapPaymentNumberRow maps snake_case RPC payload to camelCase', () => {
    const mapped = mapPaymentNumberRow({
      id: 'pn-1',
      method: 'M_PESA',
      msisdn: '+255754180001',
      masked: '+255 754 ••• 001',
      label: 'Personal',
      is_default: true,
      last_used_at: '2026-12-22T10:00:00Z',
      created_at: '2026-12-20T10:00:00Z',
    });
    assert.equal(mapped.id, 'pn-1');
    assert.equal(mapped.method, 'M_PESA');
    assert.equal(mapped.isDefault, true);
    assert.equal(mapped.lastUsedAt, '2026-12-22T10:00:00Z');
  });

  check('UI-18: pickCheckoutPaymentNumber prefers saved default for selected method, then fallback', () => {
    const saved = [
      mapPaymentNumberRow({
        id: '1',
        method: 'M_PESA',
        msisdn: '+255754000001',
        is_default: true,
        last_used_at: '2026-12-22T09:00:00Z',
      }),
      mapPaymentNumberRow({
        id: '2',
        method: 'AIRTEL_MONEY',
        msisdn: '+255784000002',
        is_default: false,
      }),
    ];

    const mpesa = pickCheckoutPaymentNumber({
      savedNumbers: saved,
      selectedMethod: 'MPESA',
      profilePhone: '+255754180099',
    });
    assert.equal(mpesa.phone, '+255754000001');
    assert.equal(mpesa.fromSavedDefault, true);
    assert.equal(mpesa.usedLastTime, true);

    const airtel = pickCheckoutPaymentNumber({
      savedNumbers: saved,
      selectedMethod: 'AIRTEL',
      profilePhone: '+255754180099',
    });
    assert.equal(airtel.phone, '+255784000002');
    assert.equal(airtel.usedLastTime, false);

    const tigoFallback = pickCheckoutPaymentNumber({
      savedNumbers: saved,
      selectedMethod: 'TIGO',
      profilePhone: '+255713999999',
    });
    assert.equal(tigoFallback.phone, '+255713999999');
  });

  check('UI-18: mapMyFavouritesResponse maps dishes and restaurants to camelCase', () => {
    const res = mapMyFavouritesResponse({
      dishes: [
        {
          id: 'd-1',
          name_en: 'Pilau',
          name_sw: 'Pilau',
          price_tzs: 12000,
          is_available: true,
          is_sold_out_today: false,
          has_modifiers: true,
          restaurant_id: 'r-1',
          restaurant_name: 'Mama Amina',
          branch_id: 'b-1',
          open_now: true,
          is_busy: false,
          eta_min: 25,
          eta_max: 35,
        },
      ],
      restaurants: [
        {
          id: 'r-1',
          name: 'Mama Amina',
          area: 'Sinza',
          rating: 4.8,
          review_count: 14,
          open_now: true,
          eta_min: 25,
          eta_max: 35,
        },
      ],
    });
    assert.equal(res.dishes.length, 1);
    assert.equal(res.dishes[0].priceTzs, 12000);
    assert.equal(res.dishes[0].hasModifiers, true);
    assert.equal(res.restaurants[0].reviewCount, 14);
  });

  return { passed, failed };
}
