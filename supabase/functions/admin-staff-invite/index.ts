import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';

Deno.serve(withObserve('admin-staff-invite', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const replyJson = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return replyJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return replyJson(401, { success: false, error: 'UNAUTHORIZED' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceRoleKey) {
      return replyJson(500, { success: false, error: 'SERVER_CONFIGURATION_ERROR' });
    }

    const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userErr } = await userClient.auth.getUser(authHeader.slice(7));
    if (userErr || !user) {
      return replyJson(401, { success: false, error: 'UNAUTHORIZED' });
    }

    const { data: permitted, error: permErr } = await userClient.rpc('has_admin_permission', {
      p_permission: 'staff.manage',
    });
    if (permErr || !permitted) {
      return replyJson(403, {
        success: false,
        error: 'ADMIN_PERMISSION_REQUIRED',
        message: 'Permission staff.manage with MFA AAL2 is required.',
      });
    }

    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const roles = Array.isArray(body?.roles) ? body.roles : [];
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : 'Staff invitation';

    if (!email || !email.includes('@') || roles.length === 0) {
      return replyJson(400, { success: false, error: 'INVALID_INPUT' });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing } = await adminClient
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    let targetUserId = existing?.id as string | undefined;

    if (!targetUserId) {
      const { data: invited, error: invErr } = await adminClient.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName || email.split('@')[0] },
      });
      if (invErr || !invited?.user?.id) {
        return replyJson(400, {
          success: false,
          error: 'INVITE_FAILED',
          message: invErr?.message || 'Could not invite user by email.',
        });
      }
      targetUserId = invited.user.id;
    }

    // Call update_admin_staff_roles_secure as the caller so SUPER_ADMIN / self / audit rules run as actor
    const { data: res, error: rpcErr } = await userClient.rpc('update_admin_staff_roles_secure', {
      p_user_id: targetUserId,
      p_roles: roles,
      p_reason: reason || `Invited ${email}`,
    });

    if (rpcErr) {
      return replyJson(403, {
        success: false,
        error: 'ROLE_ASSIGN_FAILED',
        message: rpcErr.message,
      });
    }

    return replyJson(200, { success: true, ...(res as Record<string, unknown>) });
  } catch (err) {
    return replyJson(500, {
      success: false,
      error: err instanceof Error ? err.message : 'INTERNAL_ERROR',
    });
  }
}));
