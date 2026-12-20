import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { getEnabledPaymentMethodCodes } from '../_shared/payments/enabledMethods.ts';
import { getRequestIp } from '../_shared/security/rateLimit.ts';
import { enforcePaymentMethodsRateLimit } from '../_shared/security/endpointRateLimits.ts';

Deno.serve(withObserve('payment-methods', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const jsonHeaders = {
    ...corsHeaders,
    'Content-Type': 'application/json',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response(
      JSON.stringify({ success: false, error: 'METHOD_NOT_ALLOWED' }),
      { status: 405, headers: jsonHeaders }
    );
  }

  const baseEnabled = getEnabledPaymentMethodCodes();
  let disabledMethods: string[] = [];

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (supabaseUrl && serviceRoleKey) {
      const adminClient = createClient(supabaseUrl, serviceRoleKey);
      const clientIp = getRequestIp(req);
      const authHeader = req.headers.get('Authorization') || '';
      const rateLimit = await enforcePaymentMethodsRateLimit(
        adminClient,
        authHeader ? authHeader.slice(-16) : clientIp,
        clientIp
      );
      if (!rateLimit.allowed) {
        return new Response(
          JSON.stringify({ success: false, error: rateLimit.errorCode || 'PAYMENT_METHODS_RATE_LIMITED' }),
          { status: 429, headers: jsonHeaders }
        );
      }

      const { data } = await adminClient
        .from('platform_operational_settings')
        .select('disabled_payment_methods')
        .eq('id', true)
        .maybeSingle();
      if (Array.isArray(data?.disabled_payment_methods)) {
        disabledMethods = data.disabled_payment_methods.map((m: string) =>
          String(m).toUpperCase()
        );
      }
    }
  } catch {
    // Non-fatal; create-payment enforces authoritatively
  }

  const enabledMethods = baseEnabled.filter(
    (code) => !disabledMethods.includes(String(code).toUpperCase())
  );

  return new Response(
    JSON.stringify({
      success: true,
      enabledMethods,
      disabledMethods,
    }),
    { status: 200, headers: jsonHeaders }
  );
}));
