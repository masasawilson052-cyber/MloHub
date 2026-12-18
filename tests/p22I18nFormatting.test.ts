import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { AREA_TRANSLATIONS_EN, AREA_TRANSLATIONS_SW } from '../i18n/allAreas';
import { translate } from '../i18n/translate';
import { portalEn } from '../i18n/portal.en';
import { portalSw } from '../i18n/portal.sw';
import { SIGNUP_EN } from '../i18n/signup.en';
import { SIGNUP_SW } from '../i18n/signup.sw';
import { ADMIN_EN } from '../i18n/admin.en';
import { ADMIN_SW } from '../i18n/admin.sw';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import { PHONE_AUTH_EN } from '../i18n/phoneAuth.en';
import { PHONE_AUTH_SW } from '../i18n/phoneAuth.sw';
import { ORDERS_P16_EN } from '../i18n/ordersP16.en';
import { ORDERS_P16_SW } from '../i18n/ordersP16.sw';
import {
  formatMoney,
  formatDistance,
  formatTimeWindow,
  formatTimeOnly,
  formatDateTime,
  formatDateOnly,
  formatRelativeTime,
  formatCount,
} from '../utils/format';

export function runP22I18nFormattingSuite(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('🌍 PROMPT P2-2: i18n, SWAHILI GLOSSARY & FORMATTING SUITE');
  console.log('================================================================');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, label: string) {
    if (condition) {
      console.log(`  ✓ ${label}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${label}`);
      failed++;
    }
  }

  const root = process.cwd();

  // 1. Area translation dictionaries EN/SW key parity
  const areaEnKeys = Object.keys(AREA_TRANSLATIONS_EN).sort();
  const areaSwKeys = Object.keys(AREA_TRANSLATIONS_SW).sort();
  assert(
    areaEnKeys.length > 1000 && areaEnKeys.length === areaSwKeys.length,
    `Area dictionaries have matching key count (${areaEnKeys.length} keys)`
  );
  const missingInSw = areaEnKeys.filter((k) => !(k in AREA_TRANSLATIONS_SW));
  const missingInEn = areaSwKeys.filter((k) => !(k in AREA_TRANSLATIONS_EN));
  assert(
    missingInSw.length === 0 && missingInEn.length === 0,
    `Zero missing EN/SW keys across all area dictionaries`
  );

  // 2. Module translation files EN/SW parity
  const modulePairs: Array<[string, Record<string, string>, Record<string, string>]> = [
    ['portal', portalEn as Record<string, string>, portalSw as Record<string, string>],
    ['signup', SIGNUP_EN as Record<string, string>, SIGNUP_SW as Record<string, string>],
    ['admin', ADMIN_EN as Record<string, string>, ADMIN_SW as Record<string, string>],
    ['discovery', DISCOVERY_EN as Record<string, string>, DISCOVERY_SW as Record<string, string>],
    ['phoneAuth', PHONE_AUTH_EN as Record<string, string>, PHONE_AUTH_SW as Record<string, string>],
    ['ordersP16', ORDERS_P16_EN as Record<string, string>, ORDERS_P16_SW as Record<string, string>],
  ];
  for (const [name, enDict, swDict] of modulePairs) {
    const enK = Object.keys(enDict).sort();
    const swK = Object.keys(swDict).sort();
    const ok = enK.length === swK.length && enK.every((k, idx) => k === swK[idx]);
    assert(ok, `i18n/${name} EN/SW exact key parity (${enK.length} keys)`);
  }

  // 3. Every file in i18n/areas/ is under 400 lines
  const areasDir = path.join(root, 'i18n', 'areas');
  const areaFiles = fs.readdirSync(areasDir).filter((f) => f.endsWith('.ts'));
  assert(areaFiles.length >= 12, `i18n/areas/ split into ${areaFiles.length} modular files`);
  const oversized = areaFiles.filter((f) => {
    const lines = fs.readFileSync(path.join(areasDir, f), 'utf8').split(/\r?\n/).length;
    return lines >= 400;
  });
  assert(oversized.length === 0, `All i18n/areas/*.ts files are under 400 lines (oversized: ${oversized.length})`);

  // 4. translate() helper interpolation & fallback
  const sampleKey = areaEnKeys[0];
  assert(
    translate(sampleKey, 'en') === AREA_TRANSLATIONS_EN[sampleKey] &&
      translate(sampleKey, 'sw') === AREA_TRANSLATIONS_SW[sampleKey],
    'translate() resolves both EN and SW area keys cleanly'
  );

  // 5. Swahili glossary doc exists with canonical terms
  const glossaryPath = path.join(root, 'docs', 'swahili-glossary.md');
  const glossaryText = fs.existsSync(glossaryPath) ? fs.readFileSync(glossaryPath, 'utf8').toLowerCase() : '';
  assert(
    glossaryText.includes('oda') &&
      glossaryText.includes('mgahawa') &&
      glossaryText.includes('jikoni') &&
      glossaryText.includes('mapato') &&
      glossaryText.includes('malipo') &&
      glossaryText.includes('kuchukua mwenyewe'),
    'docs/swahili-glossary.md exists with canonical Swahili glossary terms'
  );

  // 6. utils/format.ts helpers
  assert(formatMoney(4500) === 'TZS 4,500', 'formatMoney(4500) === "TZS 4,500"');
  assert(formatMoney(0) === 'TZS 0', 'formatMoney(0) === "TZS 0"');
  assert(formatMoney(12500.7) === 'TZS 12,501', 'formatMoney rounds decimals to integer TZS');
  assert(formatDistance(850) === '850 m', 'formatDistance(850) === "850 m"');
  assert(formatDistance(4200) === '4.2 km', 'formatDistance(4200) === "4.2 km"');
  assert(formatTimeWindow(25, 35, 'en') === '25–35 min', 'formatTimeWindow EN === "25–35 min"');
  assert(formatTimeWindow(25, 35, 'sw') === 'dakika 25–35', 'formatTimeWindow SW === "dakika 25–35"');

  // Dar es Salaam (UTC+3) date/time checks
  // Reference "now": 2026-12-13 15:00 EAT = 2026-12-13T12:00:00Z
  const nowEat = new Date('2026-12-13T12:00:00Z');
  // Today 14:05 EAT = 2026-12-13T11:05:00Z
  assert(
    formatDateTime('2026-12-13T11:05:00Z', 'sw', nowEat) === 'Leo 14:05',
    'formatDateTime today SW === "Leo 14:05" (Africa/Dar_es_Salaam)'
  );
  assert(
    formatDateTime('2026-12-13T11:05:00Z', 'en', nowEat) === 'Today 14:05',
    'formatDateTime today EN === "Today 14:05" (Africa/Dar_es_Salaam)'
  );
  // Yesterday 19:08 EAT = 2026-12-12T16:08:00Z
  assert(
    formatDateTime('2026-12-12T16:08:00Z', 'sw', nowEat) === 'Jana 19:08',
    'formatDateTime yesterday SW === "Jana 19:08"'
  );
  // Friday 11 Dec 2026 10:00 EAT = 2026-12-11T07:00:00Z
  assert(
    formatDateTime('2026-12-11T07:00:00Z', 'sw', nowEat) === 'Ijumaa 11 Des',
    'formatDateTime earlier SW === "Ijumaa 11 Des"'
  );
  assert(formatTimeOnly('2026-12-13T11:05:00Z') === '14:05', 'formatTimeOnly EAT === "14:05"');
  assert(formatDateOnly('2026-12-11T07:00:00Z', 'sw') === '11 Des 2026', 'formatDateOnly SW === "11 Des 2026"');

  // Relative time
  const fiveMinAgo = new Date(nowEat.getTime() - 5 * 60 * 1000);
  assert(
    formatRelativeTime(fiveMinAgo, 'sw', nowEat) === 'dakika 5 zilizopita',
    'formatRelativeTime SW === "dakika 5 zilizopita"'
  );
  assert(
    formatRelativeTime(fiveMinAgo, 'en', nowEat) === '5 min ago',
    'formatRelativeTime EN === "5 min ago"'
  );

  // Counts & plurals
  assert(formatCount(1, 'order', 'sw') === 'oda 1', 'formatCount(1, "order", "sw") === "oda 1"');
  assert(formatCount(3, 'order', 'sw') === 'oda 3', 'formatCount(3, "order", "sw") === "oda 3"');
  assert(formatCount(1, 'order', 'en') === '1 order', 'formatCount(1, "order", "en") === "1 order"');
  assert(formatCount(3, 'order', 'en') === '3 orders', 'formatCount(3, "order", "en") === "3 orders"');

  // 7. LanguageContext persists to profiles.language and loads area dictionaries via loader
  const langCtxSrc = fs.readFileSync(path.join(root, 'context', 'LanguageContext.tsx'), 'utf8');
  assert(
    langCtxSrc.includes('i18n/loader') &&
      langCtxSrc.includes(".from('profiles').update({ language: lang })"),
    'LanguageContext loads area dictionaries via i18n/loader and persists language to profiles.language'
  );

  // 8. Zero remaining inline language ternaries guard script passes
  let ternaryCheckPassed = false;
  try {
    execSync('node scripts/check-no-language-ternaries.mjs', { cwd: root, stdio: 'pipe' });
    ternaryCheckPassed = true;
  } catch {
    ternaryCheckPassed = false;
  }
  assert(ternaryCheckPassed, 'scripts/check-no-language-ternaries.mjs passes with 0 remaining ternaries');

  return { passed, failed };
}

if (require.main === module) {
  const res = runP22I18nFormattingSuite();
  console.log(`\nP2-2 Results: ${res.passed} Passed | ${res.failed} Failed`);
  process.exit(res.failed > 0 ? 1 : 0);
}
