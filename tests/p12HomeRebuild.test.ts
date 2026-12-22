import * as fs from 'fs';
import * as path from 'path';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import { getCuisineIconName } from '../theme/icons';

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

  // 2. Cuisine fallback icons use Lucide IconName (never emojis)
  assert(getCuisineIconName('Nyama Choma & Grill') === 'flame', 'Grill maps to flame');
  assert(getCuisineIconName('Cafe & Coffee') === 'cafe', 'Cafe maps to cafe');
  assert(getCuisineIconName('Seafood') === 'fish', 'Seafood maps to fish');
  assert(getCuisineIconName('Fast Food & Chips') === 'fastFood', 'Fast food maps to fastFood');
  assert(getCuisineIconName('Swahili Pilau') === 'food', 'Default maps to food');

  // 3. Structural guarantees and file size (< 400 lines) for Home UI files
  const root = process.cwd();
  const touchedFiles = [
    'app/(tabs)/index.tsx',
    'components/Header.tsx',
    'components/home/RestaurantFeedCard.tsx',
    'components/home/NearYouFeed.tsx',
    'components/home/HomeModeAndFilters.tsx',
    'components/home/HomeTopBar.tsx',
    'components/home/HomeSearchPill.tsx',
    'components/home/HomeModalsHost.tsx',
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

  const cardSrc = fs.readFileSync(path.resolve(root, 'components/home/RestaurantFeedCard.tsx'), 'utf8');
  assert(!cardSrc.includes('onReserve'), 'RestaurantFeedCard has no Reserve button prop');

  return { passed, failed };
}
