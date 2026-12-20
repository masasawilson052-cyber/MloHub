import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { getPayoutGateway, namesMatchForPayout } from '../_shared/payouts/PayoutGateway.ts';

function maskIdentifier(
  identifier: string,
  type: 'MOBILE_MONEY' | 'BANK_ACCOUNT'
): string {
  const clean = identifier.trim();

  if (type === 'MOBILE_MONEY') {
    return '***' + clean.slice(-3);
  }

  return '****' + clean.slice(-4);
}

Deno.serve(withObserve('create-payout-destination', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  try {
    const auth = req.headers.get('Authorization');
    if (!auth?.startsWith('Bearer ')) {
      return reply(401, { success: false, error: 'UNAUTHORIZED', message: 'Missing Authorization header.' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      return reply(500, { success: false, error: 'SERVER_CONFIGURATION_ERROR' });
    }

    // 1. Authenticate user via JWT
    const token = auth.slice(7);
    const authClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: auth } },
    });

    const { data: { user }, error: userErr } = await authClient.auth.getUser(token);
    if (userErr || !user) {
      return reply(401, { success: false, error: 'INVALID_SESSION', message: 'User session is invalid or expired.' });
    }

    // 2. Parse and validate input payload
    const body = await req.json().catch(() => ({}));
    const {
      restaurantId,
      destinationType,
      provider,
      accountIdentifier,
      accountName,
      isDefault = false,
    } = body;

    if (!restaurantId || typeof restaurantId !== 'string') {
      return reply(400, { success: false, error: 'INVALID_RESTAURANT_ID', message: 'restaurantId is required.' });
    }

    if (destinationType !== 'MOBILE_MONEY' && destinationType !== 'BANK_ACCOUNT') {
      return reply(400, {
        success: false,
        error: 'INVALID_DESTINATION_TYPE',
        message: 'destinationType must be MOBILE_MONEY or BANK_ACCOUNT.',
      });
    }

    if (!provider || typeof provider !== 'string') {
      return reply(400, { success: false, error: 'INVALID_PROVIDER', message: 'provider is required.' });
    }

    if (!accountIdentifier || typeof accountIdentifier !== 'string' || accountIdentifier.trim().length < 6) {
      return reply(400, {
        success: false,
        error: 'INVALID_ACCOUNT_IDENTIFIER',
        message: 'Valid account identifier is required.',
      });
    }

    if (!accountName || typeof accountName !== 'string' || accountName.trim().length === 0) {
      return reply(400, { success: false, error: 'INVALID_ACCOUNT_NAME', message: 'accountName is required.' });
    }

    // Privileged admin client to verify membership and perform atomic secure insert
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 3. Verify restaurant membership & permissions
    // Payout destination changes: OWNER preferred, or financial MANAGER.
    const { data: member, error: memberErr } = await adminClient
      .from('restaurant_members')
      .select('role, permissions, is_active')
      .eq('restaurant_id', restaurantId)
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle();

    const isPlatformAdmin = user.app_metadata?.role === 'SUPER_ADMIN' || user.app_metadata?.role === 'ADMIN';

    if (!isPlatformAdmin) {
      if (memberErr || !member) {
        return reply(403, {
          success: false,
          error: 'FORBIDDEN',
          message: 'Caller is not an active member of the specified restaurant.',
        });
      }

      const isOwner = member.role === 'OWNER';
      const perms = Array.isArray(member.permissions) ? member.permissions : [];
      const isFinanceManager =
        member.role === 'MANAGER' &&
        (perms.includes('ALL') || perms.includes('FINANCE') || perms.includes('MANAGE_FINANCE'));

      if (!isOwner && !isFinanceManager) {
        return reply(403, {
          success: false,
          error: 'FORBIDDEN',
          message: 'Only the restaurant OWNER or permitted financial MANAGER can manage payout destinations.',
        });
      }

      // 3b. Require fresh sign-in (within last 10 minutes) — works for phone-only owners without passwords
      const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0;
      if (!lastSignInMs || Date.now() - lastSignInMs > 10 * 60 * 1000) {
        return reply(403, {
          success: false,
          error: 'RECENT_SIGN_IN_REQUIRED',
          message: 'Please sign in again (within the last 10 minutes) before changing your payout destination.',
        });
      }

      // 3c. Require recent owner OTP verification (SMS phone OTP or email OTP fallback, purpose PAYOUT_DESTINATION_CHANGE)
      const { data: ownerMembers } = await adminClient
        .from('restaurant_members')
        .select('user_id')
        .eq('restaurant_id', restaurantId)
        .eq('role', 'OWNER')
        .eq('is_active', true);

      const ownerIds = (ownerMembers || []).map((m: any) => m.user_id).filter(Boolean);
      const { data: ownerProfiles } = ownerIds.length
        ? await adminClient.from('profiles').select('phone, email').in('id', ownerIds)
        : { data: [] as any[] };

      const ownerPhones = (ownerProfiles || [])
        .map((p: any) => String(p.phone || '').replace(/[^0-9]/g, ''))
        .filter((d: string) => d.length >= 9)
        .map((d: string) => (d.startsWith('255') ? `+${d}` : d.startsWith('0') ? `+255${d.slice(1)}` : `+255${d}`));
      const ownerEmails = (ownerProfiles || [])
        .map((p: any) => String(p.email || '').trim().toLowerCase())
        .filter((e: string) => e.includes('@'));
      const otpTargets = [...ownerPhones, ...ownerEmails];

      const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: verifiedOtp } = otpTargets.length
        ? await adminClient
            .from('otp_challenges')
            .select('id')
            .in('phone', otpTargets)
            .eq('purpose', 'PAYOUT_DESTINATION_CHANGE')
            .eq('is_verified', true)
            .is('invalidated_at', null)
            .gte('created_at', cutoffIso)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : { data: null };

      if (!verifiedOtp?.id) {
        return reply(403, {
          success: false,
          error: 'OWNER_OTP_REQUIRED',
          message: 'Fresh owner OTP verification (SMS or email) is required to add or change a payout destination.',
        });
      }

      // Consume the OTP challenge so it cannot be replayed
      await adminClient
        .from('otp_challenges')
        .update({ invalidated_at: new Date().toISOString() })
        .eq('id', verifiedOtp.id);
    }

    // 3d. Selcom / Payout provider name lookup before saving a new destination
    let lookupSource: 'SELCOM_LOOKUP' | 'MANUAL' = body?.lookupSource === 'SELCOM_LOOKUP' ? 'SELCOM_LOOKUP' : 'MANUAL';
    let ownerConfirmedNameMatch = body?.ownerConfirmedNameMatch === true;
    try {
      const gateway = getPayoutGateway();
      const lookup = await gateway.validateDestination({
        destinationType,
        accountIdentifier: accountIdentifier.trim(),
        provider: provider.trim(),
      });
      if (lookup.isValid && lookup.accountName) {
        lookupSource = 'SELCOM_LOOKUP';
        const matched = namesMatchForPayout(accountName, lookup.accountName);
        if (!matched && !ownerConfirmedNameMatch) {
          return reply(409, {
            success: false,
            error: 'PAYOUT_NAME_MISMATCH',
            lookedUpName: lookup.accountName,
            enteredName: accountName.trim(),
            requiresOwnerConfirmation: true,
            message: 'Account name does not match provider name lookup. Please confirm to continue.',
          });
        }
        if (matched) {
          ownerConfirmedNameMatch = true;
        }
      }
    } catch {
      // Gateway contract not configured in non-live envs; keep ownerConfirmedNameMatch as passed
    }

    // 4. Server-Side Masking (Client never decides masked value)
    const masked = maskIdentifier(accountIdentifier, destinationType);

    // 5. Store destination atomically inside secure database RPC
    // Note: Do NOT log accountIdentifier!
    const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
      'create_payout_destination_secure',
      {
        p_restaurant_id: restaurantId,
        p_destination_type: destinationType,
        p_provider: provider.trim(),
        p_masked_identifier: masked,
        p_account_name: accountName.trim(),
        p_raw_identifier: accountIdentifier.trim(),
        p_is_default: Boolean(isDefault),
        p_created_by: user.id,
      }
    );

    if (rpcErr || !rpcResult?.success) {
      return reply(400, {
        success: false,
        error: 'FAILED_TO_STORE_DESTINATION',
        message: 'Failed to atomically store payout destination and credentials.',
      });
    }

    if (ownerConfirmedNameMatch && rpcResult.destination_id) {
      await adminClient
        .from('merchant_payout_destinations')
        .update({
          payout_name_confirmed_by_owner: true,
          payout_name_lookup_source: lookupSource,
        })
        .eq('id', rpcResult.destination_id);
    }

    return reply(200, {
      success: true,
      destinationId: rpcResult.destination_id,
      maskedIdentifier: masked,
    });
  } catch (err: any) {
    return reply(500, {
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Payout destination was not saved.',
    });
  }
}));
