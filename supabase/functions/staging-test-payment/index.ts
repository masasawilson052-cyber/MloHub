import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { ClickPesaGateway } from '../_shared/payments/ClickPesaGateway.ts';
import { SandboxPaymentGateway } from '../_shared/payments/SandboxPaymentGateway.ts';

const PRODUCTION_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

/**
 * Pure server-side guard: strictly forbids test payments in production.
 * Checked strictly from server environment variables (never trusts client input).
 */
export function evaluateStagingTestPaymentGuard(env: {
  appEnv?: string;
  nodeEnv?: string;
  supabaseUrl?: string;
  enabledFlag?: string;
  paymentProvider?: string;
}): { allowed: boolean; reason?: string } {
  const appEnv = (env.appEnv || '').trim().toLowerCase();
  const nodeEnv = (env.nodeEnv || '').trim().toLowerCase();
  const supabaseUrl = (env.supabaseUrl || '').trim().toLowerCase();
  const enabledFlag = (env.enabledFlag || '').trim().toLowerCase();
  const paymentProvider = (env.paymentProvider || '').trim().toLowerCase();

  if (supabaseUrl.includes(PRODUCTION_PROJECT_REF)) {
    return { allowed: false, reason: 'Production Supabase project detected.' };
  }
  if (appEnv === 'production' || appEnv === 'prod' || nodeEnv === 'production') {
    return { allowed: false, reason: 'APP_ENV/NODE_ENV is production.' };
  }
  if (enabledFlag !== 'true') {
    return { allowed: false, reason: 'STAGING_TEST_PAYMENT_ENABLED is not true.' };
  }
  if (paymentProvider && paymentProvider !== 'sandbox') {
    return { allowed: false, reason: `PAYMENT_PROVIDER=${paymentProvider} is not sandbox.` };
  }
  if (!['staging', 'local', 'development', 'test'].includes(appEnv)) {
    return { allowed: false, reason: `Unsupported APP_ENV="${appEnv}".` };
  }
  return { allowed: true };
}

Deno.serve(withObserve('staging-test-payment', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const respond = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return respond(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  // Server-authoritative production block (ALWAYS 403 on production)
  const guard = evaluateStagingTestPaymentGuard({
    appEnv: Deno.env.get('APP_ENV') || Deno.env.get('MLOHUB_ENV') || '',
    nodeEnv: Deno.env.get('NODE_ENV') || '',
    supabaseUrl,
    enabledFlag: Deno.env.get('STAGING_TEST_PAYMENT_ENABLED') || '',
    paymentProvider: Deno.env.get('PAYMENT_PROVIDER') || '',
  });

  if (!guard.allowed) {
    return respond(403, {
      success: false,
      error: 'STAGING_TEST_PAYMENT_FORBIDDEN',
      message: 'Test payments are strictly forbidden in production.',
    });
  }

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { success: false, error: 'SERVER_CONFIGURATION_ERROR' });
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return respond(401, { success: false, error: 'UNAUTHORIZED' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authErr } = await userClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return respond(401, { success: false, error: 'INVALID_SESSION' });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const body = await req.json().catch(() => ({}));
  const { paymentId, orderId, merchantReference } = body as {
    paymentId?: string;
    orderId?: string;
    merchantReference?: string;
  };

  if (!paymentId && !orderId && !merchantReference) {
    return respond(400, { success: false, error: 'PAYMENT_TARGET_REQUIRED' });
  }

  let query = adminClient.from('payments').select('*');
  if (paymentId) query = query.eq('id', paymentId);
  else if (merchantReference) query = query.eq('merchant_reference', merchantReference);
  else if (orderId) query = query.eq('order_id', orderId).order('created_at', { ascending: false }).limit(1);

  const { data: payment, error: lookupErr } = await query.maybeSingle();
  if (lookupErr || !payment) {
    return respond(404, { success: false, error: 'PAYMENT_NOT_FOUND' });
  }

  // Verify caller owns the payment or is an admin
  if (payment.user_id !== authData.user.id) {
    const { data: prof } = await adminClient
      .from('profiles')
      .select('role, roles')
      .eq('id', authData.user.id)
      .maybeSingle();
    const isAdmin =
      prof?.role === 'ADMIN' ||
      prof?.role === 'SUPER_ADMIN' ||
      (Array.isArray(prof?.roles) && (prof.roles.includes('ADMIN') || prof.roles.includes('SUPER_ADMIN')));
    if (!isAdmin) {
      return respond(403, { success: false, error: 'FORBIDDEN' });
    }
  }

  if (payment.status === 'SUCCESS') {
    return respond(200, { success: true, alreadyConfirmed: true, paymentId: payment.id });
  }

  // Route through the NORMAL payment-webhook path with a real sandbox HMAC-SHA256 signature
  const merchantRef = payment.merchant_reference || payment.id;
  const gatewayRef = payment.provider_reference || `CP-SB-${Date.now()}`;

  // Ensure payment row has sandbox provider & references matching webhook verification
  if (String(payment.provider || '').toLowerCase() !== 'sandbox' || !payment.merchant_reference || !payment.provider_reference) {
    await adminClient
      .from('payments')
      .update({
        provider: 'sandbox',
        merchant_reference: merchantRef,
        provider_reference: gatewayRef,
      })
      .eq('id', payment.id)
      .eq('status', 'PENDING');
  }

  const webhookPayload = {
    eventId: `stg_evt_${payment.id}_${Date.now()}`,
    orderReference: merchantRef,
    paymentId: gatewayRef,
    status: 'SUCCESS',
    amount: Number(payment.amount_tzs),
    currency: 'TZS',
    phoneNumber: payment.phone_number || '255755000000',
    timestamp: new Date().toISOString(),
    stagingTestPayment: true,
  };

  const rawBody = JSON.stringify(webhookPayload);
  const signature = await ClickPesaGateway.computeHmacSha256(
    SandboxPaymentGateway.SANDBOX_WEBHOOK_SECRET,
    rawBody
  );

  const webhookUrl = `${supabaseUrl}/functions/v1/payment-webhook`;
  const webhookRes = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-clickpesa-signature': signature,
    },
    body: rawBody,
  });

  const webhookJson = await webhookRes.json().catch(() => ({}));
  if (!webhookRes.ok || webhookJson?.success === false) {
    return respond(webhookRes.status || 500, {
      success: false,
      error: webhookJson?.error || 'WEBHOOK_CONFIRMATION_FAILED',
      details: webhookJson,
    });
  }

  return respond(200, {
    success: true,
    viaWebhook: true,
    paymentId: payment.id,
    merchantReference: merchantRef,
    webhookResult: webhookJson,
  });
}));
