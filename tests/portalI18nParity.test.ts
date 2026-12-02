import { portalEn } from '../i18n/portal.en';
import { portalSw } from '../i18n/portal.sw';

export function runPortalI18nParityTests(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('🌍 MLOHUB PORTAL I18N EN/SW KEY PARITY SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;
  const check = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  const enKeys = Object.keys(portalEn).sort();
  const swKeys = Object.keys(portalSw).sort();

  check(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `Exact key parity between portal.en.ts (${enKeys.length}) and portal.sw.ts (${swKeys.length})`
  );

  for (const key of enKeys as (keyof typeof portalEn)[]) {
    const enVal = portalEn[key];
    const swVal = portalSw[key];
    check(typeof enVal === 'string' && enVal.trim().length > 0, `EN key ${key} is non-empty`);
    check(typeof swVal === 'string' && swVal.trim().length > 0, `SW key ${key} is non-empty`);
    check(!enVal.includes(' / '), `EN key ${key} has no mixed slash bilingual string`);
    check(!swVal.includes(' / '), `SW key ${key} has no mixed slash bilingual string`);
  }

  // Verify core simple Swahili kitchen terms
  check(portalSw.portalOrder === 'Agizo', 'SW Order === Agizo');
  check(portalSw.portalAccept === 'Kubali', 'SW Accept === Kubali');
  check(portalSw.portalReject === 'Kataa', 'SW Reject === Kataa');
  check(portalSw.portalCooking === 'Inapikwa', 'SW Cooking === Inapikwa');
  check(portalSw.portalReady === 'Tayari', 'SW Ready === Tayari');
  check(portalSw.portalEarnings === 'Mapato', 'SW Earnings === Mapato');

  console.log(`  ✓ Checked ${enKeys.length} portal EN/SW keys (${passed} passed, ${failed} failed)\n`);
  return { passed, failed };
}

if (require.main === module) {
  const res = runPortalI18nParityTests();
  process.exit(res.failed > 0 ? 1 : 0);
}
