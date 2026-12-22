import * as fs from 'fs';
import * as path from 'path';
import { BASE_CUSTOMER_EN } from '../i18n/base.en';
import { BASE_CUSTOMER_SW } from '../i18n/base.sw';

export function runUi21FinalPassTests(): { passed: number; failed: number } {
  console.log('\n=== UI-21: Final Pass, Cleanup & 2.0 Release Suite ===');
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

  const root = process.cwd();

  // 1. Version 2.0.0 in app.json
  const appJson = JSON.parse(fs.readFileSync(path.resolve(root, 'app.json'), 'utf8'));
  assert(appJson?.expo?.version === '2.0.0', `app.json version is 2.0.0 (got ${appJson?.expo?.version})`);

  // 2. Customer EN/SW dictionary parity
  const enKeys = Object.keys(BASE_CUSTOMER_EN);
  const swKeys = Object.keys(BASE_CUSTOMER_SW);
  const missingInSw = enKeys.filter((k) => !(k in BASE_CUSTOMER_SW));
  const missingInEn = swKeys.filter((k) => !(k in BASE_CUSTOMER_EN));
  assert(
    missingInSw.length === 0 && missingInEn.length === 0,
    `BASE_CUSTOMER_EN and BASE_CUSTOMER_SW have full key parity (missing SW: ${missingInSw.length}, EN: ${missingInEn.length})`
  );

  // 3. No customer-facing "Takeaway" copy on discovery/checkout labels
  assert(
    BASE_CUSTOMER_EN.factsServiceTakeaway === 'Pickup' &&
      BASE_CUSTOMER_EN.fulfillmentTakeaway === 'Pickup' &&
      BASE_CUSTOMER_EN.discoveryBadgeTakeawayOnly === 'Pickup only',
    'Customer-facing fulfillment copy uses Pickup instead of Takeaway'
  );

  // 4. Dead discovery components deleted
  const deleted = [
    'components/discovery/HomeSmartRails.tsx',
    'components/discovery/ValueMealsLane.tsx',
    'components/discovery/PopularNearYouRow.tsx',
    'components/discovery/NewNearYouRow.tsx',
  ];
  for (const rel of deleted) {
    assert(!fs.existsSync(path.resolve(root, rel)), `Dead file deleted: ${rel}`);
  }

  // 5. Reduced motion coverage across animated components
  const animatedFiles = [
    'components/favourites/HeartButton.tsx',
    'components/ui/BrandedLoader.tsx',
    'components/ui/Skeleton.tsx',
    'components/ui/BottomSheet.tsx',
  ];
  for (const rel of animatedFiles) {
    const src = fs.readFileSync(path.resolve(root, rel), 'utf8');
    assert(src.includes('useReducedMotion'), `${rel} respects useReducedMotion`);
  }

  // 6. Maestro flows 05 & 06 present
  assert(
    fs.existsSync(path.resolve(root, 'tests/maestro/05_search_add_checkout.yaml')) &&
      fs.existsSync(path.resolve(root, 'tests/maestro/06_offline_browse.yaml')),
    'Maestro flows 05_search_add_checkout and 06_offline_browse exist'
  );

  return { passed, failed };
}
