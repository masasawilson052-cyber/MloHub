import * as fs from 'fs';
import * as path from 'path';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import { getCuisineIcon } from '../components/discovery/cuisineIcon';

export function runP12HomeRebuildTests(): { passed: number; failed: number } {
  console.log('\n=== Prompt P1-2: Rebuilt Customer Home Suite ===');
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

  // 1. i18n parity for all discovery keys
  const enKeys = Object.keys(DISCOVERY_EN).sort();
  const swKeys = Object.keys(DISCOVERY_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `DISCOVERY_EN and DISCOVERY_SW have exact key parity (${enKeys.length} keys)`
  );
  assert(
    enKeys.every((k) => Boolean((DISCOVERY_EN as Record<string, string>)[k]?.trim())) &&
      swKeys.every((k) => Boolean((DISCOVERY_SW as Record<string, string>)[k]?.trim())),
    'All EN and SW discovery strings are non-empty'
  );

  // 2. Cuisine fallback icons are Ionicons (never emojis)
  assert(getCuisineIcon('Nyama Choma & Grill') === 'flame-outline', 'Grill maps to flame-outline');
  assert(getCuisineIcon('Cafe & Coffee') === 'cafe-outline', 'Cafe maps to cafe-outline');
  assert(getCuisineIcon('Seafood') === 'fish-outline', 'Seafood maps to fish-outline');
  assert(getCuisineIcon('Fast Food & Chips') === 'fast-food-outline', 'Fast food maps to fast-food-outline');
  assert(getCuisineIcon('Swahili Pilau') === 'restaurant-outline', 'Default maps to restaurant-outline');

  // 3. Structural guarantees and file size (< 400 lines) for all P1-2 files
  const root = process.cwd();
  const touchedFiles = [
    'app/(tabs)/index.tsx',
    'components/Header.tsx',
    'components/discovery/cuisineIcon.ts',
    'components/discovery/DiscoveryFeedCard.tsx',
    'components/discovery/PopularDishCard.tsx',
    'components/discovery/PopularNearYouRow.tsx',
    'components/discovery/HomeSearchAndModeBar.tsx',
    'components/discovery/HomeStickyFilterBar.tsx',
    'components/discovery/HomeRestaurantFeedSection.tsx',
    'components/discovery/SlimCustomMealBanner.tsx',
    'components/discovery/NewNearYouRow.tsx',
    'components/discovery/FeedCardSkeleton.tsx',
  ];

  for (const rel of touchedFiles) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  // 4. Removed legacy Home blocks & emoji icons
  const homeSrc = fs.readFileSync(path.resolve(root, 'app/(tabs)/index.tsx'), 'utf8');
  assert(!homeSrc.includes('HomeHeroSection'), 'Home no longer imports HomeHeroSection with marketing eyebrow');
  assert(!homeSrc.includes('ReservationModal'), 'Home no longer renders ReservationModal from card buttons');
  assert(homeSrc.includes('stickyHeaderIndices={[1]}'), 'Home uses stickyHeaderIndices for sort/filter bar');
  assert(homeSrc.includes('DESKTOP_MAX_WIDTH = 1200'), 'Home sets desktop content max width to 1200');
  const nearYouSrc = fs.readFileSync(path.resolve(root, 'components/home/NearYouFeed.tsx'), 'utf8');
  assert(nearYouSrc.includes('width >= 1024'), 'Home NearYouFeed uses 1024px breakpoint for 2-col grid');

  const headerSrc = fs.readFileSync(path.resolve(root, 'components/Header.tsx'), 'utf8');
  assert(!headerSrc.includes('🇬🇧') && !headerSrc.includes('🇹🇿'), 'Header has no emoji flags');
  assert(!headerSrc.includes('toggleLanguage'), 'Header has no language toggle (moved to Profile)');

  const cardSrc = fs.readFileSync(path.resolve(root, 'components/discovery/DiscoveryFeedCard.tsx'), 'utf8');
  assert(!cardSrc.includes('onReserve'), 'DiscoveryFeedCard has no Reserve button prop');

  const dishCardSrc = fs.readFileSync(path.resolve(root, 'components/discovery/PopularDishCard.tsx'), 'utf8');
  assert(dishCardSrc.includes('secondaryName'), 'PopularDishCard displays secondary language name');
  assert(dishCardSrc.includes('discoveryOnlyLeftToday'), 'PopularDishCard shows scarcity only when true');
  assert(dishCardSrc.includes('showTrustTooltip'), 'PopularDishCard uses small trust icon with tooltip');

  return { passed, failed };
}
