const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SUPABASE_KEY_RE = /\b(?:sb_secret_|sb_publishable_|sbp_)[A-Za-z0-9._-]{8,}\b/g;
const TZ_PHONE_RE = /(?:\+?255[\s-]?\d(?:[\s-]?\d){8}|0[67]\d(?:[\s-]?\d){7}|\+?[0-9]{9,15})/g;

export function scrubEdgePii(input: string): string {
  return String(input || '')
    .replace(JWT_RE, '[token]')
    .replace(SUPABASE_KEY_RE, '[key]')
    .replace(EMAIL_RE, '[email]')
    .replace(TZ_PHONE_RE, '[phone]')
    .trim();
}

function safeEnvGet(key: string): string | undefined {
  try {
    return typeof Deno !== 'undefined' ? Deno.env.get(key) : undefined;
  } catch {
    return undefined;
  }
}

function parseSentryDsn(dsn: string): { endpoint: string; authHeader: string } | null {
  try {
    const u = new URL(dsn.trim());
    const projectId = u.pathname.replace(/^\/+/, '');
    const publicKey = u.username;
    if (!projectId || !publicKey) return null;
    const endpoint = `${u.protocol}//${u.host}/api/${projectId}/store/`;
    const authHeader = `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=mlohub-edge/1.0`;
    return { endpoint, authHeader };
  } catch {
    return null;
  }
}

async function reportEdgeErrorToSentry(args: {
  dsn: string;
  fn: string;
  requestId: string;
  status: number;
  message: string;
  stack?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const parsed = parseSentryDsn(args.dsn);
  if (!parsed) return;
  const payload = {
    event_id: crypto.randomUUID().replace(/-/g, ''),
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'javascript',
    level: 'error',
    environment: safeEnvGet('APP_ENV') || 'staging',
    tags: {
      fn: args.fn,
      request_id: args.requestId,
      status: String(args.status),
    },
    exception: {
      values: [
        {
          type: 'EdgeFunctionError',
          value: scrubEdgePii(args.message),
          stacktrace: args.stack
            ? {
                frames: scrubEdgePii(args.stack)
                  .split('\n')
                  .slice(0, 15)
                  .map((line) => ({ filename: line.trim() })),
              }
            : undefined,
        },
      ],
    },
  };
  try {
    const doFetch = args.fetchImpl || fetch;
    await doFetch(parsed.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': parsed.authHeader,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Never cascade telemetry errors
  }
}

export interface ObserveOptions {
  getDsn?: () => string | undefined;
  logLine?: (_line: string) => void;
  fetchImpl?: typeof fetch;
}

export function withObserve(
  fnName: string,
  handler: (req: Request) => Promise<Response> | Response,
  options?: ObserveOptions
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const requestId = (req.headers.get('x-request-id') || '').trim() || crypto.randomUUID();
    const start = performance.now();
    let status = 200;
    let errorCode: string | undefined;
    let res: Response;

    try {
      res = await handler(req);
      status = res.status;
      if (status >= 500) {
        errorCode = `HTTP_${status}`;
        const dsn = options?.getDsn ? options.getDsn() : safeEnvGet('SENTRY_DSN');
        if (dsn) {
          await reportEdgeErrorToSentry({
            dsn,
            fn: fnName,
            requestId,
            status,
            message: `${fnName} returned HTTP ${status}`,
            fetchImpl: options?.fetchImpl,
          });
        }
      }
    } catch (err) {
      status = 500;
      errorCode = err instanceof Error ? err.name || 'UNHANDLED_ERROR' : 'UNHANDLED_ERROR';
      const errMsg = err instanceof Error ? err.message : String(err);
      const errStack = err instanceof Error ? err.stack : undefined;
      const dsn = options?.getDsn ? options.getDsn() : safeEnvGet('SENTRY_DSN');
      if (dsn) {
        await reportEdgeErrorToSentry({
          dsn,
          fn: fnName,
          requestId,
          status,
          message: errMsg,
          stack: errStack,
          fetchImpl: options?.fetchImpl,
        });
      }
      res = new Response(
        JSON.stringify({ error: 'Internal server error', request_id: requestId }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    const ms = Math.max(0, Math.round(performance.now() - start));
    const logEntry: Record<string, unknown> = {
      fn: fnName,
      request_id: requestId,
      status,
      ms,
    };
    if (errorCode) logEntry.error_code = errorCode;
    const line = JSON.stringify(logEntry);
    if (options?.logLine) options.logLine(line);
    else console.log(line);

    const headers = new Headers(res.headers);
    headers.set('x-request-id', requestId);
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  };
}
