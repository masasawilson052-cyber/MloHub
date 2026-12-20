export interface TurnstileVerifyParams {
  token?: string | null;
  remoteIp?: string;
  platform?: string | null;
  secretKey?: string;
  appEnv?: string;
  verifyUrl?: string;
  fetchFn?: typeof fetch;
}

export interface TurnstileVerifyResult {
  ok: boolean;
  skipped?: boolean;
  errorCode?: 'TURNSTILE_REQUIRED' | 'TURNSTILE_FAILED' | 'TURNSTILE_NOT_CONFIGURED';
}

const DEFAULT_TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstileToken(
  params: TurnstileVerifyParams
): Promise<TurnstileVerifyResult> {
  const platform = String(params.platform || '').toLowerCase();
  // Native apps skip Turnstile and rely on per-IP / per-phone rate limits
  if (platform && platform !== 'web') {
    return { ok: true, skipped: true };
  }

  const secret = (params.secretKey ?? '').trim();
  const appEnv = (params.appEnv || 'development').toLowerCase();

  if (!secret) {
    if (appEnv === 'production') {
      return { ok: false, errorCode: 'TURNSTILE_NOT_CONFIGURED' };
    }
    return { ok: true, skipped: true };
  }

  const token = (params.token || '').trim();
  if (!token) {
    return { ok: false, errorCode: 'TURNSTILE_REQUIRED' };
  }

  const fetchImpl = params.fetchFn || fetch;
  try {
    const resp = await fetchImpl(params.verifyUrl || DEFAULT_TURNSTILE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        response: token,
        remoteip: params.remoteIp || undefined,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { success?: boolean };
    if (resp.ok && data?.success === true) {
      return { ok: true };
    }
    return { ok: false, errorCode: 'TURNSTILE_FAILED' };
  } catch {
    return { ok: false, errorCode: 'TURNSTILE_FAILED' };
  }
}
