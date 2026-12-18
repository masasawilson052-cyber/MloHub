const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SUPABASE_KEY_RE = /\b(?:sb_secret_|sb_publishable_|sbp_)[A-Za-z0-9._-]{8,}\b/g;
// Tanzanian mobile / phone formats: +255..., 255..., 07xx..., 06xx... (with optional spaces/dashes)
const TZ_PHONE_RE = /(?:\+?255[\s-]?\d(?:[\s-]?\d){8}|0[67]\d(?:[\s-]?\d){7}|\+?[0-9]{9,15})/g;

export function scrubPii(input: string, maxLen?: number): string {
  const scrubbed = String(input || '')
    .replace(JWT_RE, '[token]')
    .replace(SUPABASE_KEY_RE, '[key]')
    .replace(EMAIL_RE, '[email]')
    .replace(TZ_PHONE_RE, '[phone]')
    .trim();
  return typeof maxLen === 'number' ? scrubbed.slice(0, maxLen) : scrubbed;
}

export function scrubUnknownPii<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return scrubPii(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubUnknownPii(item, depth + 1)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (lower === 'password' || lower === 'pin' || lower === 'authorization' || lower === 'apikey') {
        out[k] = '[redacted]';
      } else {
        out[k] = scrubUnknownPii(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

export function scrubSentryEvent<T extends Record<string, any>>(event: T): T {
  const cloned: Record<string, any> = { ...event };
  if (typeof cloned.message === 'string') {
    cloned.message = scrubPii(cloned.message);
  }
  if (cloned.exception?.values && Array.isArray(cloned.exception.values)) {
    cloned.exception = {
      ...cloned.exception,
      values: cloned.exception.values.map((ex: any) => ({
        ...ex,
        value: typeof ex?.value === 'string' ? scrubPii(ex.value) : ex?.value,
      })),
    };
  }
  if (cloned.request && typeof cloned.request === 'object') {
    const req = { ...cloned.request };
    delete req.data;
    delete req.cookies;
    if (req.headers && typeof req.headers === 'object') {
      const hdrs = { ...req.headers };
      delete hdrs.authorization;
      delete hdrs.Authorization;
      delete hdrs.apikey;
      delete hdrs.cookie;
      req.headers = scrubUnknownPii(hdrs);
    }
    if (typeof req.url === 'string') req.url = scrubPii(req.url);
    if (typeof req.query_string === 'string') req.query_string = scrubPii(req.query_string);
    cloned.request = req;
  }
  if (cloned.extra) cloned.extra = scrubUnknownPii(cloned.extra);
  if (cloned.contexts) cloned.contexts = scrubUnknownPii(cloned.contexts);
  if (Array.isArray(cloned.breadcrumbs)) {
    cloned.breadcrumbs = cloned.breadcrumbs.map((b: any) => scrubSentryBreadcrumb(b));
  }
  if (cloned.user && typeof cloned.user === 'object') {
    // Only keep anonymized user id
    cloned.user = cloned.user.id ? { id: String(cloned.user.id) } : undefined;
  }
  return cloned as T;
}

export function scrubSentryBreadcrumb<T extends Record<string, any>>(breadcrumb: T): T {
  const cloned: Record<string, any> = { ...breadcrumb };
  if (typeof cloned.message === 'string') {
    cloned.message = scrubPii(cloned.message);
  }
  if (cloned.data) {
    cloned.data = scrubUnknownPii(cloned.data);
  }
  return cloned as T;
}
