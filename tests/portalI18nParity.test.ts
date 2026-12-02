import { portalEn } from '../i18n/portal.en';
import { portalSw } from '../i18n/portal.sw';
import { SIGNUP_EN } from '../i18n/signup.en';
import { SIGNUP_SW } from '../i18n/signup.sw';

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

  // Verify restaurant signup & application status EN/SW key parity
  const signupEnKeys = Object.keys(SIGNUP_EN).sort();
  const signupSwKeys = Object.keys(SIGNUP_SW).sort();
  check(
    signupEnKeys.length === signupSwKeys.length && signupEnKeys.every((k, i) => k === signupSwKeys[i]),
    `Exact key parity between signup.en.ts (${signupEnKeys.length}) and signup.sw.ts (${signupSwKeys.length})`
  );
  for (const key of signupEnKeys as (keyof typeof SIGNUP_EN)[]) {
    const enVal = SIGNUP_EN[key];
    const swVal = SIGNUP_SW[key];
    check(typeof enVal === 'string' && enVal.trim().length > 0, `Signup EN key ${key} is non-empty`);
    check(typeof swVal === 'string' && swVal.trim().length > 0, `Signup SW key ${key} is non-empty`);
  }
  check(SIGNUP_SW.appStatusPageTitle === 'Hali ya ombi', 'SW appStatusPageTitle === Hali ya ombi');

  console.log(
    `  ✓ Checked ${enKeys.length} portal + ${signupEnKeys.length} signup EN/SW keys (${passed} passed, ${failed} failed)\n`
  );
  return { passed, failed };
}

if (require.main === module) {
  const res = runPortalI18nParityTests();
  process.exit(res.failed > 0 ? 1 : 0);
}
