/**
 * Production Restricted CORS Configuration for Supabase Edge Functions (Prompt P0-2)
 *
 * Allowed web origins = built-in MloHub origins + exact https:// origins from ALLOWED_ORIGINS
 * (comma-separated, trimmed; wildcards rejected).
 * Localhost / 127.0.0.1 origins are allowed ONLY when APP_ENV is not 'production'.
 * Native mobile requests (no Origin header) remain allowed.
 */

export const ALLOWED_WEB_ORIGINS: readonly string[] = [
  'https://mlohub.co.tz',
  'https://www.mlohub.co.tz',
  'https://admin.mlohub.co.tz',
  'https://portal.mlohub.co.tz',
  'https://mlohub.vercel.app',
];

const STANDARD_ALLOW_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-clickpesa-signature, clickpesa-signature, x-selcom-signature, selcom-signature, digest, timestamp, idempotency-key';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': STANDARD_ALLOW_HEADERS,
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

export interface CorsEnvOptions {
  allowedOrigins?: string;
  appEnv?: string;
}

function readEnvVar(name: string): string {
  try {
    const denoEnv = (globalThis as any)?.Deno?.env;
    if (denoEnv && typeof denoEnv.get === 'function') {
      return String(denoEnv.get(name) || '');
    }
  } catch {
    // fallback to process.env
  }
  if (typeof process !== 'undefined' && process?.env) {
    return String(process.env[name] || '');
  }
  return '';
}

/**
 * Parses comma-separated exact https:// origins from ALLOWED_ORIGINS.
 * Strictly rejects wildcards (*), non-https schemes, or origins with paths/queries.
 */
export function parseAllowedOriginsEnv(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const results: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed.includes('*')) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') continue;
      if (parsed.pathname !== '/' && parsed.pathname !== '') continue;
      if (parsed.search || parsed.hash) continue;
      results.push(parsed.origin);
    } catch {
      // ignore invalid origin entries
    }
  }
  return results;
}

function isLocalDevOrigin(origin: string): boolean {
  return /^http:\/\/localhost(:\d+)?$/.test(origin) || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
}

/**
 * Returns origin-restricted CORS headers for an incoming HTTP request.
 */
export function corsHeadersFor(req: Request, envOverrides?: CorsEnvOptions): Record<string, string> {
  const origin = req.headers.get('origin');

  // Native apps or direct server requests don't provide an Origin header
  if (!origin) {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': STANDARD_ALLOW_HEADERS,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    };
  }

  const appEnv = (envOverrides?.appEnv ?? readEnvVar('APP_ENV')).trim().toLowerCase();
  const rawAllowedEnv = envOverrides?.allowedOrigins ?? readEnvVar('ALLOWED_ORIGINS');
  const dynamicAllowed = parseAllowedOriginsEnv(rawAllowedEnv);

  const isProduction = appEnv === 'production';
  const isAllowed =
    ALLOWED_WEB_ORIGINS.includes(origin) ||
    dynamicAllowed.includes(origin) ||
    /^https:\/\/([a-zA-Z0-9-]+\.)?mlohub\.co\.tz$/.test(origin) ||
    (!isProduction && isLocalDevOrigin(origin));

  if (isAllowed) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': STANDARD_ALLOW_HEADERS,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
  }

  // Fail-closed for disallowed foreign web origins (and localhost in production)
  return {
    'Access-Control-Allow-Origin': 'https://mlohub.co.tz',
    'Access-Control-Allow-Headers': STANDARD_ALLOW_HEADERS,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Vary': 'Origin',
  };
}
