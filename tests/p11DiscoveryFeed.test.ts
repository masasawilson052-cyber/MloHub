/**
 * Prompt P1-1 Unit Tests:
 *  - Discovery i18n EN/SW key parity (zero missing or empty strings)
 *  - Distance & EAT opening-time formatting (never "0 m" for null/invalid)
 *  - Filter JSON builder
 *  - Customer default location has no fake "Mikocheni" default
 */
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import {
  formatDistanceLabel,
  formatOpensAtEat,
  buildFeedFiltersJson,
} from '../repositories/discoveryFeed.repository';
import { DEFAULT_DAR_LOCATION } from '../utils/customerLocationResolver';

export async function runP11DiscoveryFeedTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, name: string, detail?: string) => {
    if (cond) {
      console.log(`  ✓ ${name}`);
      passed++;
    } else {
      console.error(`  ✗ ${name}${detail ? ` (${detail})` : ''}`);
      failed++;
    }
  };

  console.log('\n================================================================');
  console.log('🧭 PROMPT P1-1: DISCOVERY FEED, REAL DEFAULTS & I18N PARITY');
  console.log('================================================================');

  // 1. No fake Mikocheni default in customer location state
  assert(
    DEFAULT_DAR_LOCATION.serviceAreaName === undefined && DEFAULT_DAR_LOCATION.source === 'NONE',
    'DEFAULT_DAR_LOCATION has no fake Mikocheni serviceAreaName and source=NONE'
  );

  // 2. Distance formatting
  assert(formatDistanceLabel(null) === null, 'formatDistanceLabel(null) returns null (never "0 m")');
  assert(formatDistanceLabel(-5) === null, 'formatDistanceLabel(-5) returns null');
  assert(formatDistanceLabel(0) === '50 m', 'formatDistanceLabel(0) rounds up to 50 m minimum');
  assert(formatDistanceLabel(420) === '400 m', 'formatDistanceLabel(420) formats meters cleanly');
  assert(formatDistanceLabel(1450) === '1.4 km' || formatDistanceLabel(1450) === '1.5 km', 'formatDistanceLabel(1450) formats km cleanly');
  assert(formatDistanceLabel(15200) === '15.2 km', 'formatDistanceLabel(15200) -> "15.2 km"');

  // 3. EAT opening time formatting (UTC+3)
  assert(formatOpensAtEat(null) === null, 'formatOpensAtEat(null) returns null');
  assert(
    formatOpensAtEat('2026-12-12T04:00:00Z') === '07:00',
    'formatOpensAtEat converts 04:00 UTC -> 07:00 EAT',
    String(formatOpensAtEat('2026-12-12T04:00:00Z'))
  );

  // 4. Filter JSON serialization
  const built = buildFeedFiltersJson({
    maxPriceTzs: 10000,
    maxDistanceM: 3000,
    openNow: true,
    verifiedKitchen: true,
    cuisine: 'Swahili',
    query: ' pilau ',
    ward: 'Mbezi Beach',
  });
  assert(built.max_price_tzs === 10000, 'buildFeedFiltersJson serializes max_price_tzs');
  assert(built.max_distance_m === 3000, 'buildFeedFiltersJson serializes max_distance_m');
  assert(built.open_now === true, 'buildFeedFiltersJson serializes open_now');
  assert(built.verified_kitchen === true, 'buildFeedFiltersJson serializes verified_kitchen');
  assert(built.cuisine === 'Swahili', 'buildFeedFiltersJson serializes cuisine');
  assert(built.query === 'pilau', 'buildFeedFiltersJson trims query');
  assert(built.ward === 'Mbezi Beach', 'buildFeedFiltersJson serializes ward');

  // 5. EN / SW discovery dictionary key parity
  const enKeys = Object.keys(DISCOVERY_EN).sort();
  const swKeys = Object.keys(DISCOVERY_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `DISCOVERY_EN and DISCOVERY_SW have exact key parity (${enKeys.length} keys)`
  );
  const emptyEn = enKeys.filter((k) => !(DISCOVERY_EN as any)[k]?.trim());
  const emptySw = swKeys.filter((k) => !(DISCOVERY_SW as any)[k]?.trim());
  assert(emptyEn.length === 0 && emptySw.length === 0, 'Zero empty EN/SW discovery translation values');

  console.log(`\n✓ P1-1 unit suite finished: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
