/**
 * Static build stamp utilities (Prompt P0-2).
 * Uses direct process.env.EXPO_PUBLIC_* references so Expo / Metro inlines them at build time.
 */

const SW_MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface BuildInfo {
  appEnv: string;
  commit: string;
  buildTimeIso: string | null;
}

export function getBuildInfo(overrides?: Partial<{
  appEnv: string | undefined;
  commit: string | undefined;
  buildTimeIso: string | undefined;
}>): BuildInfo {
  const rawEnv =
    overrides && 'appEnv' in overrides
      ? overrides.appEnv
      : process.env.EXPO_PUBLIC_APP_ENV;
  const rawCommit =
    overrides && 'commit' in overrides
      ? overrides.commit
      : process.env.EXPO_PUBLIC_BUILD_COMMIT;
  const rawTime =
    overrides && 'buildTimeIso' in overrides
      ? overrides.buildTimeIso
      : process.env.EXPO_PUBLIC_BUILD_TIME;

  const appEnv = (rawEnv || 'local').trim().toLowerCase();
  const commit = (rawCommit || '').trim() || 'dev';
  const buildTimeIso = (rawTime || '').trim() || null;

  return { appEnv, commit, buildTimeIso };
}

/**
 * Formats an ISO timestamp in Africa/Dar_es_Salaam (UTC+3, no DST) as "12 Des 14:05" (sw) or "12 Dec 14:05" (en).
 */
export function formatBuildTimeEat(iso: string | null | undefined, lang: 'en' | 'sw' = 'sw'): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  // EAT is permanently UTC+3 (no DST in Tanzania)
  const eat = new Date(ms + 3 * 60 * 60 * 1000);
  const day = eat.getUTCDate();
  const month = (lang === 'sw' ? SW_MONTHS : EN_MONTHS)[eat.getUTCMonth()];
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${hh}:${mm}`;
}

export function formatEnvironmentBannerText(info: BuildInfo = getBuildInfo()): string {
  const tag =
    info.appEnv === 'staging'
      ? 'STAGING'
      : info.appEnv === 'demo'
      ? 'DEMO'
      : 'LOCAL';
  const parts = ['MAJARIBIO', tag, info.commit];
  const eatTime = formatBuildTimeEat(info.buildTimeIso, 'sw');
  if (eatTime) parts.push(eatTime);
  return parts.join(' • ');
}

export function formatBuildStampLine(
  info: BuildInfo = getBuildInfo(),
  lang: 'en' | 'sw' = 'en'
): string {
  const eatTime = formatBuildTimeEat(info.buildTimeIso, lang);
  const envLabel = info.appEnv.toUpperCase();
  return eatTime
    ? `${envLabel} • ${info.commit} • ${eatTime} EAT`
    : `${envLabel} • ${info.commit}`;
}
