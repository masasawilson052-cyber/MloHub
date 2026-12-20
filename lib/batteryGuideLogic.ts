export type DeviceMaker = 'tecno' | 'infinix' | 'itel' | 'samsung' | 'xiaomi' | 'other';

export const ALERT_TEST_STALE_MS = 7 * 24 * 60 * 60 * 1000;
export const LAST_ALERT_TEST_KEY = 'mlohub_last_alert_test_at';
export const BATTERY_GUIDE_SEEN_KEY = 'mlohub_battery_guide_seen';

export function detectDeviceMaker(
  brand?: string | null,
  manufacturer?: string | null
): DeviceMaker {
  const combined = `${brand || ''} ${manufacturer || ''}`.trim().toLowerCase();
  if (!combined) return 'other';
  if (combined.includes('tecno')) return 'tecno';
  if (combined.includes('infinix')) return 'infinix';
  if (combined.includes('itel')) return 'itel';
  if (combined.includes('samsung')) return 'samsung';
  if (combined.includes('xiaomi') || combined.includes('redmi') || combined.includes('poco')) {
    return 'xiaomi';
  }
  return 'other';
}

export function getDeviceMakerLabel(maker: DeviceMaker): string {
  switch (maker) {
    case 'tecno':
      return 'Tecno';
    case 'infinix':
      return 'Infinix';
    case 'itel':
      return 'itel';
    case 'samsung':
      return 'Samsung';
    case 'xiaomi':
      return 'Xiaomi / Redmi';
    default:
      return 'Android';
  }
}

export function isAlertTestStale(
  lastTestedAtIso?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!lastTestedAtIso) return true;
  const parsed = new Date(lastTestedAtIso).getTime();
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed > ALERT_TEST_STALE_MS;
}

export function getDeviceMakerSteps(maker: DeviceMaker, language: 'en' | 'sw'): string[] {
  const isSw = language === 'sw';
  if (maker === 'tecno' || maker === 'infinix' || maker === 'itel') {
    return isSw
      ? [
          '1. Betri: Fungua Mipangilio > Betri > MloHub Partner > chagua "Usizuie" (Unrestricted).',
          '2. Kuanza kiotomatiki (Auto-start): Fungua Phone Master > Usimamizi wa App > Auto-start > washa MloHub Partner.',
          '3. Funga kwenye Recents: Fungua orodha ya programu za hivi karibuni (Recents), vuta MloHub Partner chini au bonyeza alama ya kufuli.',
        ]
      : [
          '1. Battery: Open Settings > Battery > MloHub Partner > select "Unrestricted".',
          '2. Auto-start: Open Phone Master > App Management > Auto-start > turn ON MloHub Partner.',
          '3. Lock in Recents: Open recent apps, pull down or tap the lock icon on MloHub Partner.',
        ];
  }
  if (maker === 'samsung') {
    return isSw
      ? [
          '1. Betri: Mipangilio > Programu > MloHub Partner > Betri > chagua "Isiyo na kikomo" (Unrestricted).',
          '2. Usilaze app: Mipangilio > Utunzaji wa Kifaa > Betri > Vikomo vya matumizi > Never sleeping apps > ongeza MloHub Partner.',
          '3. Funga kwenye Recents: Kwenye Recents, gusa ikoni ya MloHub Partner > "Keep open".',
        ]
      : [
          '1. Battery: Settings > Apps > MloHub Partner > Battery > select "Unrestricted".',
          '2. Never sleeping: Settings > Device care > Battery > Background usage limits > Never sleeping apps > add MloHub Partner.',
          '3. Lock in Recents: In Recent apps, tap the MloHub Partner icon > "Keep open".',
        ];
  }
  if (maker === 'xiaomi') {
    return isSw
      ? [
          '1. Betri: Mipangilio > Programu > MloHub Partner > Kiokoa betri > chagua "Hakuna vikwazo" (No restrictions).',
          '2. Auto-start: Mipangilio > Programu > Ruhusa > Autostart > washa MloHub Partner.',
          '3. Funga kwenye Recents: Bonyeza kwa muda mrefu MloHub Partner kwenye Recents > gusa alama ya kufuli.',
        ]
      : [
          '1. Battery: Settings > Apps > MloHub Partner > Battery saver > select "No restrictions".',
          '2. Auto-start: Settings > Apps > Permissions > Autostart > turn ON MloHub Partner.',
          '3. Lock in Recents: Long-press MloHub Partner in Recent apps > tap the lock icon.',
        ];
  }
  return isSw
    ? [
        '1. Betri: Mipangilio > Programu > MloHub Partner > Betri > chagua "Usizuie" (Unrestricted).',
        '2. Data za chinichini: Hakikisha "Background data" na "Unrestricted data" zimewashwa.',
        '3. Funga kwenye Recents: Kwenye orodha ya programu za hivi karibuni, funga MloHub Partner isifutwe.',
      ]
    : [
        '1. Battery: Settings > Apps > MloHub Partner > Battery > select "Unrestricted".',
        '2. Background data: Ensure "Background data" is turned ON.',
        '3. Lock in Recents: In Recent apps, lock MloHub Partner so Android keeps it running.',
      ];
}
