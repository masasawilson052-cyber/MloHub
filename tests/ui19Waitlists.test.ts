import * as fs from 'fs';
import * as path from 'path';
import {
  isAreaServedByLaunchZones,
  minutesUntilBranchOpens,
  shouldShowAreaNotServedCard,
  shouldShowOpenAlertButton,
} from '../components/waitlists/waitlistLogic';
import { WAITLISTS_UI19_EN } from '../i18n/waitlistsUi19.en';
import { WAITLISTS_UI19_SW } from '../i18n/waitlistsUi19.sw';

export function runUi19WaitlistsTests(): { passed: number; failed: number } {
  console.log('\n=== UI-19: Waitlists Suite ===');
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

  // 1. i18n parity
  const enKeys = Object.keys(WAITLISTS_UI19_EN).sort();
  const swKeys = Object.keys(WAITLISTS_UI19_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `WAITLISTS_UI19_EN and WAITLISTS_UI19_SW have exact parity (${enKeys.length} keys)`
  );

  // 2. Area-not-served logic
  const zones = [
    { id: '1', zoneName: 'Sinza', city: 'Dar es Salaam', isOpen: true },
    { id: '2', zoneName: 'Bunju', city: 'Dar es Salaam', isOpen: false },
  ];
  assert(isAreaServedByLaunchZones('Sinza', zones) === true, 'Sinza is served');
  assert(isAreaServedByLaunchZones('Bunju', zones) === false, 'Bunju is not served yet');
  assert(
    shouldShowAreaNotServedCard({ areaName: 'Bunju', zones, feedItemCount: 0, browsingAnyway: false }) === true,
    'AreaNotServedCard shows for outside-zone empty feed'
  );
  assert(
    shouldShowAreaNotServedCard({ areaName: 'Bunju', zones, feedItemCount: 2, browsingAnyway: false }) === false,
    'AreaNotServedCard hides when feed has results'
  );
  assert(
    shouldShowAreaNotServedCard({ areaName: 'Bunju', zones, feedItemCount: 0, browsingAnyway: true }) === false,
    'AreaNotServedCard hides when user clicks Look around anyway'
  );

  // 3. Open-alert button hidden when opening within 15 minutes
  const now = Date.parse('2026-12-22T12:00:00Z');
  assert(minutesUntilBranchOpens('2026-12-22T12:10:00Z', now) === 10, 'minutesUntilBranchOpens computes 10 min');
  const soon = shouldShowOpenAlertButton(false, '2026-12-22T12:10:00Z', now);
  assert(soon.showButton === false && soon.opensInMinutes === 10, 'OpenAlertButton hidden when opening in <= 15 min');
  const later = shouldShowOpenAlertButton(false, '2026-12-22T13:00:00Z', now);
  assert(later.showButton === true, 'OpenAlertButton shown when opening in > 15 min');
  const openNow = shouldShowOpenAlertButton(true, null, now);
  assert(openNow.showButton === false, 'OpenAlertButton hidden when branch is open');

  // 4. File sizes (< 400 lines) & persistence check
  const root = process.cwd();
  const files = [
    'repositories/waitlists.repository.ts',
    'components/waitlists/waitlistLogic.ts',
    'components/home/AreaNotServedCard.tsx',
    'components/restaurant-page/OpenAlertButton.tsx',
    'components/notifications/WaitingForList.tsx',
  ];
  for (const rel of files) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  const areaSrc = fs.readFileSync(path.resolve(root, 'components/home/AreaNotServedCard.tsx'), 'utf8');
  assert(areaSrc.includes('listMyZoneWaitlists'), 'AreaNotServedCard reads persisted joined state from server');

  const waitingSrc = fs.readFileSync(path.resolve(root, 'components/notifications/WaitingForList.tsx'), 'utf8');
  assert(
    waitingSrc.includes('cancelZoneWaitlist') && waitingSrc.includes('cancelRestaurantOpenAlert'),
    'WaitingForList removes both zone and restaurant alerts'
  );

  return { passed, failed };
}
