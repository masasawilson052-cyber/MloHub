import fs from 'fs';
import path from 'path';
import {
  ROUTE_CATEGORY_SETTINGS,
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  MARKETING_CONSENT_POLICY_VERSION,
} from '../utils/notificationSettingsMapping';

const ROOT = path.resolve(__dirname, '..');

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

export async function runP62SettingsRouteParitySuite(): Promise<{ passed: number; failed: number }> {
  const results: Array<{ name: string; pass: boolean; error?: string }> = [];
  const check = (name: string, fn: () => void) => {
    try {
      fn();
      results.push({ name, pass: true });
    } catch (e: any) {
      results.push({ name, pass: false, error: e?.message || String(e) });
    }
  };

  check('1. Settings categories match _notification_route categories 1:1 (excluding admin STAFF)', () => {
    const migrationSql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261216000019_p6_2_preferences_quiet_hours_consent.sql'),
      'utf8',
    );
    const matches = Array.from(migrationSql.matchAll(/\('[A-Z0-9_]+',\s+'([A-Z_]+)',\s+'[a-z]+',\s+'[^']+',\s+(TRUE|FALSE),\s+(TRUE|FALSE),\s+(TRUE|FALSE)\)/g));
    assert(matches.length >= 50, `Expected >= 50 route rows, found ${matches.length}`);

    const sqlCategories = new Set<string>();
    const sqlMuteByCat = new Map<string, Set<boolean>>();
    for (const m of matches) {
      const cat = m[1];
      const canMute = m[2] === 'TRUE';
      if (cat === 'STAFF') continue;
      sqlCategories.add(cat);
      const set = sqlMuteByCat.get(cat) || new Set<boolean>();
      set.add(canMute);
      sqlMuteByCat.set(cat, set);
    }

    const uiCategories = new Set(ROUTE_CATEGORY_SETTINGS.map((s) => s.category));
    for (const cat of sqlCategories) {
      assert(uiCategories.has(cat as any), `Missing UI setting for route category ${cat}`);
    }
    for (const item of ROUTE_CATEGORY_SETTINGS) {
      assert(sqlCategories.has(item.category), `Extra UI setting category ${item.category} not in _notification_route`);
      const muteValues = sqlMuteByCat.get(item.category);
      assert(Boolean(muteValues), `Missing mute flags for ${item.category}`);
      if (!item.userCanMute) {
        assert(!muteValues!.has(true), `Locked UI category ${item.category} has user_can_mute=TRUE in SQL`);
      } else {
        assert(muteValues!.has(true), `Mutable UI category ${item.category} has no user_can_mute=TRUE in SQL`);
      }
    }
  });

  check('2. Offers & promotions defaults to OFF and uses marketing_consents with policy version', () => {
    const promo = ROUTE_CATEGORY_SETTINGS.find((s) => s.category === 'PROMOTION');
    assert(Boolean(promo), 'PROMOTION setting missing');
    assert(promo!.defaultEnabled === false, 'PROMOTION must default to OFF');
    assert(promo!.storage === 'marketing_consents', 'PROMOTION must store in marketing_consents');
    assert(MARKETING_CONSENT_POLICY_VERSION === 'v1.0', 'Expected policy version v1.0');
  });

  check('3. Default quiet hours are 22:00 to 07:00', () => {
    assert(DEFAULT_QUIET_HOURS_START === '22:00:00', 'Expected 22:00:00 start');
    assert(DEFAULT_QUIET_HOURS_END === '07:00:00', 'Expected 07:00:00 end');
  });

  const failed = results.filter((r) => !r.pass);
  console.log(`\nPrompt P6-2 Suite: ${results.length - failed.length} passed, ${failed.length} failed`);
  for (const f of failed) {
    console.error(`  FAIL: ${f.name}: ${f.error}`);
  }
  if (failed.length > 0) {
    throw new Error(`${failed.length} P6-2 unit test(s) failed`);
  }
  return { passed: results.length - failed.length, failed: failed.length };
}
