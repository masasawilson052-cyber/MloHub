import { withObserve } from '../_shared/observe.ts';
// @ts-ignore
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { enforceRateLimit, getRequestIp } from '../_shared/security/rateLimit.ts';
import { verifyTurnstileToken } from '../_shared/security/turnstile.ts';
import { recordSecurityEvent } from '../_shared/security/auditLog.ts';
import { normalizePhone, sendSms } from '../_shared/sms.ts';
import { DEFAULT_PRODUCTION_REF, resolveStagingTestOtp } from '../_shared/security/stagingTestOtp.ts';

export const ALLOWED_OTP_PURPOSES = [
  'CUSTOMER_VERIFICATION',
  'CUSTOMER_REGISTRATION',
  'RESTAURANT_SIGNUP',
  'PASSWORD_RESET',
  'LOGIN',
  'VENDOR_ACTIVATION',
  'PAYOUT_DESTINATION_CHANGE',
] as const;

export type OtpPurpose = typeof ALLOWED_OTP_PURPOSES[number];

async function hmacSha256(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// @ts-ignore
Deno.serve(withObserve('send-otp', async (req: Request) => {
  const headers = corsHeadersFor(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }

  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers });
  }

  try {
    const { phone, purpose = 'CUSTOMER_VERIFICATION', language = 'sw', turnstileToken, platform } = await req.json();
    const clientIp = getRequestIp(req);

    const turnstile = await verifyTurnstileToken({
      token: turnstileToken,
      remoteIp: clientIp,
      platform: platform || req.headers.get('x-client-platform') || 'web',
      // @ts-ignore
      secretKey: Deno.env.get('TURNSTILE_SECRET_KEY') || '',
      // @ts-ignore
      appEnv: Deno.env.get('APP_ENV') || Deno.env.get('NODE_ENV') || 'development',
    });
    if (!turnstile.ok) {
      return new Response(
        JSON.stringify({ success: false, error: turnstile.errorCode || 'TURNSTILE_FAILED' }),
        { status: 403, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // Initialize Supabase Service Role client
    // @ts-ignore
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    // @ts-ignore
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // 1. Validate OTP Purpose Binding
    if (!ALLOWED_OTP_PURPOSES.includes(purpose as any)) {
      await recordSecurityEvent(supabase, {
        eventType: 'INVALID_OTP_PURPOSE',
        severity: 'MEDIUM',
        ipAddress: clientIp,
        endpoint: '/send-otp',
        details: { attemptedPurpose: purpose, phone },
      });

      return new Response(
        JSON.stringify({
          success: false,
          error: `Invalid purpose '${purpose}'. Allowed purposes: ${ALLOWED_OTP_PURPOSES.join(', ')}`,
        }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    const norm = normalizePhone(phone);
    if (!norm.valid || !norm.e164) {
      return new Response(
        JSON.stringify({ success: false, error: norm.error || 'Invalid Tanzanian phone number' }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // 2. IP Rate Limiting (10 requests per 10 minutes)
    const ipLimit = await enforceRateLimit(supabase, {
      key: `ip:${clientIp}:send-otp`,
      action: 'SEND_OTP_IP',
      maxHits: 10,
      windowSeconds: 600,
      ipAddress: clientIp,
    });

    if (!ipLimit.allowed) {
      await recordSecurityEvent(supabase, {
        eventType: 'RATE_LIMIT_EXCEEDED',
        severity: 'HIGH',
        ipAddress: clientIp,
        endpoint: '/send-otp',
        details: { reason: 'IP OTP limit reached', hits: ipLimit.currentHits },
      });

      return new Response(
        JSON.stringify({
          success: false,
          error: 'Too many OTP requests from this connection. Please try again later.',
        }),
        { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Phone Rate Limiting (5 requests per 15 minutes)
    const phoneLimit = await enforceRateLimit(supabase, {
      key: `phone:${norm.e164}:send-otp`,
      action: 'SEND_OTP_PHONE',
      maxHits: 5,
      windowSeconds: 900,
      ipAddress: clientIp,
      identifier: norm.e164,
    });

    if (!phoneLimit.allowed) {
      await recordSecurityEvent(supabase, {
        eventType: 'RATE_LIMIT_EXCEEDED',
        severity: 'HIGH',
        ipAddress: clientIp,
        endpoint: '/send-otp',
        details: { reason: 'Phone OTP limit reached', phone: norm.e164 },
      });

      return new Response(
        JSON.stringify({
          success: false,
          error: 'Too many OTP requests for this phone number. Please try again later.',
        }),
        { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // 3b. Hourly Abuse Limits (Prompt 39: per-IP 20/hour & per-phone 8/hour)
    const ipHourLimit = await enforceRateLimit(supabase, {
      key: `ip:${clientIp}:send-otp-1h`,
      action: 'SEND_OTP_IP_HOURLY',
      maxHits: 20,
      windowSeconds: 3600,
      ipAddress: clientIp,
    });
    if (!ipHourLimit.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Hourly OTP request limit exceeded for this IP. Try again in an hour.' }),
        { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }
    const phoneHourLimit = await enforceRateLimit(supabase, {
      key: `phone:${norm.e164}:send-otp-1h`,
      action: 'SEND_OTP_PHONE_HOURLY',
      maxHits: 8,
      windowSeconds: 3600,
      ipAddress: clientIp,
      identifier: norm.e164,
    });
    if (!phoneHourLimit.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Hourly OTP limit reached for this phone number. Please try again later.' }),
        { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Pepper Configuration Check
    // @ts-ignore
    const pepper = Deno.env.get('SMS_OTP_PEPPER');
    if (!pepper) {
      console.error('SMS_OTP_PEPPER is not configured.');
      return new Response(
        JSON.stringify({
          success: false,
          error: 'SERVER_CONFIGURATION_ERROR',
        }),
        {
          status: 500,
          headers: {
            ...headers,
            'Content-Type': 'application/json',
          },
        }
      );
    }

    // @ts-ignore
    const stagingTest = resolveStagingTestOtp({
      phoneE164: norm.e164,
      appEnv: Deno.env.get('APP_ENV'),
      supabaseUrl: Deno.env.get('SUPABASE_URL'),
      productionRef: DEFAULT_PRODUCTION_REF,
      testPhonesRaw: Deno.env.get('STAGING_TEST_PHONES'),
      testOtp: Deno.env.get('STAGING_TEST_OTP'),
    });

    // @ts-ignore
    const smsProvider = (Deno.env.get('SMS_PROVIDER') || '').toLowerCase();
    if (!stagingTest.enabled) {
      if (!['beem', 'nextsms'].includes(smsProvider)) throw new Error('A real SMS_PROVIDER (beem or nextsms) must be configured.');
      if (smsProvider === 'beem' && (!Deno.env.get('BEEM_API_KEY') || !Deno.env.get('BEEM_SECRET_KEY'))) throw new Error('SMS credentials are missing.');
      if (smsProvider === 'nextsms' && (!Deno.env.get('NEXTSMS_USERNAME') || !Deno.env.get('NEXTSMS_PASSWORD'))) throw new Error('SMS credentials are missing.');
    }

    // 5. Check 60s cooldown per phone
    const { data: recentChallenges } = await supabase
      .from('otp_challenges')
      .select('id, created_at, invalidated_at')
      .eq('phone', norm.e164)
      .is('invalidated_at', null)
      .order('created_at', { ascending: false })
      .limit(1);

    if (recentChallenges && recentChallenges.length > 0) {
      const elapsed = Date.now() - new Date(recentChallenges[0].created_at).getTime();
      if (elapsed < 60000) {
        const remaining = Math.ceil((60000 - elapsed) / 1000);
        return new Response(
          JSON.stringify({
            success: false,
            error: `Please wait ${remaining}s before requesting a new code.`,
            cooldownRemainingSeconds: remaining,
          }),
          { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
    }

    // 6. Invalidate all older unverified challenges for this phone
    await supabase
      .from('otp_challenges')
      .update({ invalidated_at: new Date().toISOString() })
      .eq('phone', norm.e164)
      .eq('is_verified', false)
      .is('invalidated_at', null);

    // 7. Generate Cryptographic 6-digit OTP (or use staging test OTP for listed test phones on staging only)
    let rawOtp: string;
    if (stagingTest.enabled) {
      rawOtp = stagingTest.otp;
    } else {
      const array = new Uint32Array(1);
      crypto.getRandomValues(array);
      rawOtp = (100000 + (array[0] % 900000)).toString();
    }

    // 8. Compute Salted & Peppered HMAC-SHA256 Hash
    const otpHash = await hmacSha256(`${rawOtp}:${norm.e164}`, pepper);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    // 9. Insert new challenge record with explicit purpose
    const challengeId = `otp_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const { error: dbError } = await supabase.from('otp_challenges').insert({
      id: challengeId,
      phone: norm.e164,
      otp_hash: otpHash,
      purpose,
      attempts_count: 0,
      max_attempts: 5,
      is_verified: false,
      expires_at: expiresAt,
    });

    if (dbError) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database error saving challenge' }),
        { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    // 10. Deliver via configured SMS Gateway (skipped for staging test phones on staging only)
    if (stagingTest.enabled) {
      await supabase.from('sms_logs').insert({
        id: `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
        recipient: norm.e164,
        carrier: norm.carrier,
        template_id: `OTP_${purpose}`,
        provider: 'staging_test',
        provider_message_id: `staging-test-${challengeId}`,
        status: 'SENT',
      });
    } else {
      const smsText =
        language === 'sw'
          ? `Habari! Namba yako ya uthibitisho ya MloHub (${purpose}) ni [ ${rawOtp} ]. Inatumika kwa dakika 5 tu. Usitoe kwa mtu yeyote.`
          : `Hello! Your MloHub verification code (${purpose}) is [ ${rawOtp} ]. Valid for 5 minutes only. Do not share with anyone.`;

      const smsRes = await sendSms({
        to: norm.e164,
        text: smsText,
      });

      if (!smsRes.success || !smsRes.messageId) {
        throw new Error(smsRes.error || 'SMS was not accepted by the provider.');
      }

      // 11. Log to sms_logs
      await supabase.from('sms_logs').insert({
        id: `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
        recipient: norm.e164,
        carrier: norm.carrier,
        template_id: `OTP_${purpose}`,
        provider: smsRes.provider,
        provider_message_id: smsRes.messageId,
        status: 'SENT',
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        carrierName: norm.carrier,
        maskedPhone: norm.masked,
        message:
          language === 'sw'
            ? `Msimbo umetumwa kwa njia ya SMS kupitia ${norm.carrier}.`
            : `Verification code dispatched via ${norm.carrier}.`,
      }),
      { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('Send OTP error:', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Server error' }),
      { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }
}));
