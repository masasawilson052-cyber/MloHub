/**
 * MloHub Environment Safety Guard (Prompt 36)
 *
 * Ensures EXPO_PUBLIC_APP_ENV (local | staging | production) matches the target
 * Supabase URL and NEVER allows staging/local builds to point at production
 * (rrebkpeumvqffuwtqvje) or production builds to point at staging/local.
 */

export const PRODUCTION_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

export interface EnvCheckResult {
  ok: boolean;
  appEnv: string;
  supabaseUrl: string;
  error?: string;
}

export function validateEnvironmentBoundary(
  rawEnv: string | undefined,
  rawUrl: string | undefined
): EnvCheckResult {
  const appEnv = (rawEnv || 'local').trim().toLowerCase();
  const supabaseUrl = (rawUrl || '').trim();
  const allowed = ['local', 'development', 'staging', 'production'];

  if (!allowed.includes(appEnv)) {
    return {
      ok: false,
      appEnv,
      supabaseUrl,
      error: `Invalid EXPO_PUBLIC_APP_ENV="${appEnv}". Expected one of: local, staging, production.`,
    };
  }

  if (!supabaseUrl) {
    return {
      ok: false,
      appEnv,
      supabaseUrl,
      error: 'Missing EXPO_PUBLIC_SUPABASE_URL (or SUPABASE_URL).',
    };
  }

  const pointsAtProd = supabaseUrl.toLowerCase().includes(PRODUCTION_PROJECT_REF);
  const pointsAtLocal =
    supabaseUrl.includes('127.0.0.1') || supabaseUrl.includes('localhost');

  if ((appEnv === 'staging' || appEnv === 'local' || appEnv === 'development') && pointsAtProd) {
    return {
      ok: false,
      appEnv,
      supabaseUrl,
      error: `BLOCKED: ${appEnv} build points at PRODUCTION Supabase (${PRODUCTION_PROJECT_REF})!`,
    };
  }

  if (appEnv === 'production' && !pointsAtProd) {
    return {
      ok: false,
      appEnv,
      supabaseUrl,
      error: `BLOCKED: production build does NOT point at production Supabase (${PRODUCTION_PROJECT_REF})! Got: ${supabaseUrl}`,
    };
  }

  if (appEnv === 'staging' && pointsAtLocal) {
    return {
      ok: false,
      appEnv,
      supabaseUrl,
      error: `BLOCKED: staging build points at localhost (${supabaseUrl}) instead of a hosted mlohub-staging project.`,
    };
  }

  return { ok: true, appEnv, supabaseUrl };
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].toLowerCase().includes('env-check');

if (isMain) {
  const result = validateEnvironmentBoundary(
    process.env.EXPO_PUBLIC_APP_ENV,
    process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  );
  if (!result.ok) {
    console.error(`[env-check] FAILED: ${result.error}`);
    process.exit(1);
  }
  console.log(
    `[env-check] OK: EXPO_PUBLIC_APP_ENV=${result.appEnv} -> ${result.supabaseUrl}`
  );
}
