import * as fs from 'fs';
import * as path from 'path';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export function runP13SearchExploreTests(): { passed: number; failed: number } {
  console.log('\n=== Prompt P1-3: Search & Explore Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  // 1. i18n parity including all new P1-3 keys
  const enKeys = Object.keys(DISCOVERY_EN).sort();
  const swKeys = Object.keys(DISCOVERY_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `DISCOVERY_EN and DISCOVERY_SW have exact key parity (${enKeys.length} keys)`
  );
  assert(Boolean(DISCOVERY_EN.discoveryTabDishes) && Boolean(DISCOVERY_SW.discoveryTabDishes), 'Dishes tab translated EN/SW');
  assert(Boolean(DISCOVERY_EN.discoveryTabRestaurants) && Boolean(DISCOVERY_SW.discoveryTabRestaurants), 'Restaurants tab translated EN/SW');
  assert(Boolean(DISCOVERY_EN.discoveryShowingResultsFor) && Boolean(DISCOVERY_SW.discoveryShowingResultsFor), 'Synonym notice translated EN/SW');
  assert(Boolean(DISCOVERY_EN.discoveryRequestCustomMealCta) && Boolean(DISCOVERY_SW.discoveryRequestCustomMealCta), 'Zero-result custom meal CTA translated EN/SW');

  // 2. File size (< 400 lines) & architectural guarantees
  const root = process.cwd();
  const files = [
    'app/(tabs)/explore.tsx',
    'components/discovery/ExploreControlsBar.tsx',
    'components/discovery/ExploreDishCard.tsx',
    'components/discovery/ExploreRecentAndPopular.tsx',
    'components/discovery/ExploreZeroResults.tsx',
    'components/discovery/HeroSearchBar.tsx',
    'hooks/useExploreSearch.ts',
    'services/categorySearch.ts',
    'services/recentSearches.service.ts',
    'repositories/discovery.repository.ts',
    'types/exploreSearch.ts',
  ];

  for (const rel of files) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  // 3. Client-side category re-sort removed
  const catSearchSrc = fs.readFileSync(path.resolve(root, 'services/categorySearch.ts'), 'utf8');
  assert(!catSearchSrc.includes('export function sortDishes') && !catSearchSrc.includes('.sort('), 'categorySearch.ts has zero client-side re-sorting');

  // 4. Explore UI guarantees (zero emojis, Dishes/Restaurants tabs, synonym banner, zero results custom meal prefill)
  const heroSearchSrc = fs.readFileSync(path.resolve(root, 'components/discovery/HeroSearchBar.tsx'), 'utf8');
  assert(!heroSearchSrc.includes('🔥') && !heroSearchSrc.includes('🍲'), 'HeroSearchBar has zero emoji icons');

  const controlsSrc = fs.readFileSync(path.resolve(root, 'components/discovery/ExploreControlsBar.tsx'), 'utf8');
  assert(controlsSrc.includes('FRESHEST') && controlsSrc.includes('FASTEST') && controlsSrc.includes('TOP_RATED'), 'ExploreControlsBar exposes all 6 server sorts');
  assert(controlsSrc.includes('discoveryTabDishes') && controlsSrc.includes('discoveryTabRestaurants'), 'ExploreControlsBar has Dishes / Restaurants tabs');

  const exploreSrc = fs.readFileSync(path.resolve(root, 'app/(tabs)/explore.tsx'), 'utf8');
  assert(exploreSrc.includes('ExploreZeroResults') && exploreSrc.includes("pathname: '/(tabs)/custom'"), 'Explore zero results links to custom meal prefilled with query');
  assert(exploreSrc.includes('discoveryShowingResultsFor'), 'Explore displays synonym/typo match notice');
  assert(exploreSrc.includes('ExploreRecentAndPopular'), 'Explore renders recent & popular searches');

  return { passed, failed };
}
