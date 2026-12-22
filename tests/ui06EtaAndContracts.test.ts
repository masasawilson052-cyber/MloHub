import {
  formatArrivalWindow,
  formatEtaRange,
  formatDropoffPreferenceLabel,
  formatUtensilsLabel,
} from '../utils/arrivalWindow';
import { mapRestaurantPageResponse } from '../repositories/restaurantPage.repository';
import { buildFeedFiltersJson } from '../repositories/discoveryFeed.repository';

export async function runUi06EtaAndContractsTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, cond: boolean, detail?: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] UI-06: ${name}`);
    } else {
      failed++;
      console.log(`  [FAIL] UI-06: ${name}${detail ? ` (${detail})` : ''}`);
    }
  };

  // 1. Arrival window formatting in Africa/Dar_es_Salaam (UTC+3), including midnight crossing
  const w1 = formatArrivalWindow('2026-12-20T10:20:00Z', '2026-12-20T10:35:00Z', 'en');
  check('formatArrivalWindow converts UTC to EAT 24h', w1 === '13:20 \u2013 13:35', String(w1));

  const wMidnight = formatArrivalWindow('2026-12-20T20:50:00Z', '2026-12-20T21:10:00Z', 'sw');
  check('formatArrivalWindow handles midnight crossing in EAT', wMidnight === '23:50 \u2013 00:10', String(wMidnight));

  // 2. ETA range formatting EN and SW
  check('formatEtaRange EN', formatEtaRange(25, 35, 'en') === '25\u201335 min');
  check('formatEtaRange SW', formatEtaRange(25, 35, 'sw') === 'dk 25\u201335');

  // 3. Dropoff & utensils labels
  check(
    'formatDropoffPreferenceLabel EN & SW',
    formatDropoffPreferenceLabel('MEET_AT_GATE', 'en') === 'Meet at gate' &&
      formatDropoffPreferenceLabel('MEET_AT_GATE', 'sw') === 'Kutana getini'
  );
  check(
    'formatUtensilsLabel EN & SW',
    formatUtensilsLabel(true, 'en') === 'Include utensils & napkins' &&
      formatUtensilsLabel(true, 'sw') === 'Weka vijiko na leso'
  );

  // 4. JSON contract: mapRestaurantPageResponse maps service_facts & most_ordered
  const mapped = mapRestaurantPageResponse({
    status: 'OK',
    restaurant: { id: 'r1', name: 'Test Kitchen' },
    branch: { id: 'b1', name: 'Sinza' },
    hours: { open_now: true, week: [] },
    service_facts: {
      service: 'DELIVERY',
      can_deliver: true,
      delivery_fee_from_tzs: 2000,
      min_order_tzs: 5000,
      eta_min: 25,
      eta_max: 40,
      distance_m: 1800,
      busy_extra_minutes: 10,
      handoff_minutes: 5,
      delivery_radius_m: 6000,
      pickup_eta_min: 20,
      pickup_eta_max: 35,
    },
    most_ordered: [
      {
        id: 'item_1',
        name_en: 'Pilau',
        name_sw: 'Pilau',
        price_tzs: 12000,
        is_available: true,
        is_sold_out_today: false,
        has_modifiers: false,
        rank: 1,
      },
    ],
    categories: [],
    reviews: { average: 4.8, count: 12, recent: [] },
  });
  check(
    'mapRestaurantPageResponse maps new serviceFacts & mostOrdered fields',
    mapped.serviceFacts.busyExtraMinutes === 10 &&
      mapped.serviceFacts.handoffMinutes === 5 &&
      mapped.serviceFacts.deliveryRadiusM === 6000 &&
      mapped.serviceFacts.pickupEtaMin === 20 &&
      mapped.serviceFacts.pickupEtaMax === 35 &&
      mapped.mostOrdered.length === 1 &&
      mapped.mostOrdered[0].rank === 1
  );

  // 5. buildFeedFiltersJson maps maxEtaMin and minRating
  const filters = buildFeedFiltersJson({ maxEtaMin: 30, minRating: 4.5, openNow: true });
  check(
    'buildFeedFiltersJson maps max_eta_min & min_rating',
    filters.max_eta_min === 30 && filters.min_rating === 4.5 && filters.open_now === true
  );

  return { passed, failed };
}
