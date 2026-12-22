import { withObserve } from '../_shared/observe.ts';
// @ts-ignore
import { createClient } from 'npm:@supabase/supabase-js@2';
import { enforceRateLimit, getRequestIp } from '../_shared/security/rateLimit.ts';
import { recordSecurityEvent } from '../_shared/security/auditLog.ts';
import { normalizePhone, sendSms } from '../_shared/sms.ts';
import { buildSmsText } from './smsTemplate.ts';

/**
 * Supabase Auth Send SMS Hook (Prompt P1-5).
 *
 * Verifies Standard Webhooks signature (webhook-id, webhook-timestamp, webhook-signature)
 * using SEND_SMS_HOOK_SECRET (supports raw secret or Supabase "v1,whsec_<base64>" format),
 * enforces per-phone (5/hour) and per-IP (20/hour) rate limits, and dispatches the
 * verification code in the user's language via the shared Tanzania SMS adapter.
 *
 * SECURITY: Never logs the OTP code.
 */

const MAX_TIMESTAMP_SKEW_SECONDS = 300; // 5 minutes replay protection

function decodeHookSecret(rawSecret: string): Uint8Array {
  const trimmed = rawSecret.trim();
  const stripped = trimmed.replace(/^v1,whsec_/, '').replace(/^whsec_/, '');
  if (trimmed.startsWith('v1,whsec_') || trimmed.startsWith('whsec_')) {
    const bin = atob(stripped);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  return new TextEncoder().encode(trimmed);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStandardWebhookSignature(
  rawBody: string,
  headers: Headers,
  rawSecret: string
): Promise<{ ok: boolean; reason?: string }> {
  const webhookId = headers.get('webhook-id') || '';
  const webhookTimestamp = headers.get('webhook-timestamp') || '';
  const webhookSignature = headers.get('webhook-signature') || '';

  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return { ok: false, reason: 'Missing Standard Webhooks signature headers' };
  }

  const tsNum = Number(webhookTimestamp);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, reason: 'Invalid webhook-timestamp' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: 'Webhook timestamp outside allowed window' };
  }

  const secretBytes = decodeHookSecret(rawSecret);
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedContent));
  const expectedBase64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));

  // Header may contain multiple space-separated versions, e.g. "v1,<base64> v1,<old>"
  const candidates = webhookSignature.split(/\s+/).filter(Boolean);
  for (const part of candidates) {
    const [version, sigVal] = part.split(',', 2);
    if (version === 'v1' && sigVal && timingSafeEqual(sigVal, expectedBase64)) {
      return { ok: true };
    }
  }
  return { ok: false, reason: 'Invalid webhook signature' };
}

function resolveLanguage(payload: any): 'sw' | 'en' {
  const meta = payload?.user?.user_metadata || payload?.user?.raw_user_meta_data || {};
  const raw = String(meta.language || meta.preferred_language || payload?.language || 'sw').toLowerCase();
  return raw === 'en' ? 'en' : 'sw';
}

function jsonError(status: number, message: string): Response {
  return new Response(
    JSON.stringify({
      error: {
        http_code: status,
        message,
      },
    }),
    { status, headers: { 'Content-Type': 'application/json' } }
  );
}

// @ts-ignore
Deno.serve(withObserve('send-sms-hook', async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonError(405, 'Method not allowed');
  }

  // @ts-ignore
  const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET') || '';
  if (!hookSecret) {
    console.error('[send-sms-hook] SEND_SMS_HOOK_SECRET is not configured.');
    return jsonError(500, 'SMS hook secret is not configured');
  }

  const rawBody = await req.text();
  const sigCheck = await verifyStandardWebhookSignature(rawBody, req.headers, hookSecret);
  if (!sigCheck.ok) {
    console.warn('[send-sms-hook] Signature rejected:', sigCheck.reason);
    return jsonError(401, sigCheck.reason || 'Unauthorized');
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonError(400, 'Invalid JSON payload');
  }

  const rawPhone = String(payload?.user?.phone || payload?.sms?.phone || '').trim();
  const otp = String(payload?.sms?.otp || '').trim();
  if (!rawPhone || !otp) {
    return jsonError(400, 'Missing phone or OTP in hook payload');
  }

  const norm = normalizePhone(rawPhone);
  if (!norm.valid || !norm.e164) {
    return jsonError(400, norm.error || 'Invalid Tanzanian phone number');
  }

  // @ts-ignore
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  // @ts-ignore
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const clientIp = getRequestIp(req);

  // Per-phone hourly limit: 5 requests per hour (6th is refused)
  const phoneHourLimit = await enforceRateLimit(supabase, {
    key: `phone:${norm.e164}:send-sms-hook-1h`,
    action: 'SEND_SMS_HOOK_PHONE_1H',
    maxHits: 5,
    windowSeconds: 3600,
    ipAddress: clientIp,
    identifier: norm.e164,
  });

  if (!phoneHourLimit.allowed) {
    await recordSecurityEvent(supabase, {
      eventType: 'RATE_LIMIT_EXCEEDED',
      severity: 'HIGH',
      ipAddress: clientIp,
      endpoint: '/send-sms-hook',
      details: { reason: 'Phone hourly SMS hook limit reached', maskedPhone: norm.masked },
    });
    return jsonError(429, 'Too many verification code requests for this phone number. Try again in an hour.');
  }

  // Per-IP hourly limit: 20 requests per hour
  const ipHourLimit = await enforceRateLimit(supabase, {
    key: `ip:${clientIp}:send-sms-hook-1h`,
    action: 'SEND_SMS_HOOK_IP_1H',
    maxHits: 20,
    windowSeconds: 3600,
    ipAddress: clientIp,
  });

  if (!ipHourLimit.allowed) {
    await recordSecurityEvent(supabase, {
      eventType: 'RATE_LIMIT_EXCEEDED',
      severity: 'HIGH',
      ipAddress: clientIp,
      endpoint: '/send-sms-hook',
      details: { reason: 'IP hourly SMS hook limit reached' },
    });
    return jsonError(429, 'Too many verification code requests from this network. Try again later.');
  }

  const lang = resolveLanguage(payload);
  const webHost =
    // @ts-ignore
    Deno.env.get('MLOHUB_WEB_HOST') ||
    // @ts-ignore
    Deno.env.get('APP_LINK_HOST') ||
    // @ts-ignore
    Deno.env.get('EXPO_PUBLIC_APP_URL') ||
    'mlohub.co.tz';
  const smsText = buildSmsText(otp, lang, webHost);

  // @ts-ignore
  const appEnv = (Deno.env.get('APP_ENV') || '').toLowerCase();
  // @ts-ignore
  const smsProvider = (Deno.env.get('SMS_PROVIDER') || '').toLowerCase();

  // On staging/local without a live SMS provider configured, acknowledge cleanly without logging the code
  if ((appEnv === 'staging' || appEnv === 'local') && !['beem', 'nextsms'].includes(smsProvider)) {
    console.log(`[send-sms-hook] Staging/local dry-run accepted for ${norm.masked} (lang=${lang})`);
    return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  try {
    const smsRes = await sendSms({
      to: norm.e164,
      text: smsText,
    });

    if (!smsRes.success || !smsRes.messageId) {
      console.error(`[send-sms-hook] SMS provider rejected dispatch for ${norm.masked}`);
      return jsonError(502, 'SMS provider failed to accept message');
    }

    // Log delivery metadata ONLY — never log the OTP code or message text
    await supabase.from('sms_logs').insert({
      id: `sms_hook_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
      recipient: norm.e164,
      carrier: norm.carrier,
      template_id: `AUTH_SMS_HOOK_${lang.toUpperCase()}`,
      provider: smsRes.provider,
      provider_message_id: smsRes.messageId,
      status: 'SENT',
    });

    return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (err: any) {
    console.error(`[send-sms-hook] Dispatch error for ${norm.masked}:`, err?.message || 'unknown');
    return jsonError(502, 'Failed to send verification SMS');
  }
}));
