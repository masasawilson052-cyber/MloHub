-- ============================================================================
-- P5-1 (Part 2): Admin Role Permission Catalogue, has_admin_permission(),
--                ADMIN -> SUPER_ADMIN Promotion & Staff Management RPCs
-- ============================================================================

-- 1. Permission catalogue table (seeded by migration; read-only to authenticated)
CREATE TABLE IF NOT EXISTS public.admin_role_permissions (
    role       public.user_role_enum NOT NULL,
    permission TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    PRIMARY KEY (role, permission)
);

ALTER TABLE public.admin_role_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin staff can read role permissions" ON public.admin_role_permissions;
CREATE POLICY "Admin staff can read role permissions"
    ON public.admin_role_permissions
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.status = 'ACTIVE'
              AND (
                  p.role IN ('SUPER_ADMIN'::public.user_role_enum, 'OPERATIONS'::public.user_role_enum, 'SUPPORT'::public.user_role_enum, 'FINANCE'::public.user_role_enum, 'MODERATOR'::public.user_role_enum, 'ONBOARDING'::public.user_role_enum, 'VIEWER'::public.user_role_enum)
                  OR p.roles && ARRAY['SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER']::public.user_role_enum[]
              )
        )
    );

REVOKE ALL ON public.admin_role_permissions FROM PUBLIC, anon;
GRANT SELECT ON public.admin_role_permissions TO authenticated;
GRANT ALL ON public.admin_role_permissions TO service_role;

-- Seed role -> permission matrix
INSERT INTO public.admin_role_permissions (role, permission)
VALUES
    -- SUPER_ADMIN (all 16 permissions)
    ('SUPER_ADMIN', 'ops.view'),
    ('SUPER_ADMIN', 'ops.act'),
    ('SUPER_ADMIN', 'support.view'),
    ('SUPER_ADMIN', 'support.reply'),
    ('SUPER_ADMIN', 'support.refund_request'),
    ('SUPER_ADMIN', 'pii.reveal'),
    ('SUPER_ADMIN', 'users.suspend'),
    ('SUPER_ADMIN', 'restaurants.approve'),
    ('SUPER_ADMIN', 'restaurants.suspend'),
    ('SUPER_ADMIN', 'moderation.act'),
    ('SUPER_ADMIN', 'finance.view'),
    ('SUPER_ADMIN', 'finance.approve'),
    ('SUPER_ADMIN', 'settings.edit'),
    ('SUPER_ADMIN', 'staff.manage'),
    ('SUPER_ADMIN', 'audit.view'),
    ('SUPER_ADMIN', 'platform.delete'),

    -- OPERATIONS
    ('OPERATIONS', 'ops.view'),
    ('OPERATIONS', 'ops.act'),
    ('OPERATIONS', 'restaurants.approve'),
    ('OPERATIONS', 'restaurants.suspend'),
    ('OPERATIONS', 'audit.view'),

    -- SUPPORT
    ('SUPPORT', 'ops.view'),
    ('SUPPORT', 'support.view'),
    ('SUPPORT', 'support.reply'),
    ('SUPPORT', 'support.refund_request'),
    ('SUPPORT', 'pii.reveal'),
    ('SUPPORT', 'users.suspend'),

    -- FINANCE
    ('FINANCE', 'finance.view'),
    ('FINANCE', 'finance.approve'),
    ('FINANCE', 'audit.view'),

    -- MODERATOR (narrowed: no restaurants.suspend, no platform.delete)
    ('MODERATOR', 'support.view'),
    ('MODERATOR', 'moderation.act'),
    ('MODERATOR', 'users.suspend'),

    -- ONBOARDING
    ('ONBOARDING', 'ops.view'),
    ('ONBOARDING', 'restaurants.approve'),

    -- VIEWER (read-only)
    ('VIEWER', 'ops.view'),
    ('VIEWER', 'support.view'),
    ('VIEWER', 'finance.view'),
    ('VIEWER', 'audit.view')
ON CONFLICT (role, permission) DO NOTHING;

-- 2. Promote existing active ADMIN accounts to SUPER_ADMIN
--    (Pre-flight query documented in docs/release-checklist.md)
UPDATE public.profiles
SET role = 'SUPER_ADMIN'::public.user_role_enum,
    roles = ARRAY(
        SELECT DISTINCT
            CASE WHEN r = 'ADMIN'::public.user_role_enum THEN 'SUPER_ADMIN'::public.user_role_enum ELSE r END
        FROM unnest(COALESCE(roles, ARRAY['ADMIN'::public.user_role_enum])) AS r
    ),
    account_type = CASE WHEN account_type = 'ADMIN' THEN 'SUPER_ADMIN' ELSE account_type END,
    updated_at = timezone('utc', now())
WHERE role = 'ADMIN'::public.user_role_enum
   OR 'ADMIN'::public.user_role_enum = ANY(roles)
   OR account_type = 'ADMIN';

-- 3. Update is_admin(UUID), is_finance_admin(UUID) and add has_admin_permission(TEXT)
CREATE OR REPLACE FUNCTION public.is_admin(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF (auth.jwt() ->> 'role') = 'service_role' THEN
        RETURN TRUE;
    END IF;

    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_user_id
          AND status = 'ACTIVE'
          AND (
              role = ANY(ARRAY['ADMIN','SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER']::public.user_role_enum[])
              OR roles && ARRAY['ADMIN','SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER']::public.user_role_enum[]
              OR account_type IN ('ADMIN', 'SUPER_ADMIN')
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_admin_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_role TEXT := COALESCE(auth.role(), '');
    v_aal  TEXT;
BEGIN
    IF v_role = 'service_role' OR (auth.jwt() ->> 'role') = 'service_role' THEN
        RETURN TRUE;
    END IF;

    IF v_uid IS NULL OR p_permission IS NULL OR length(trim(p_permission)) = 0 THEN
        RETURN FALSE;
    END IF;

    BEGIN
        v_aal := auth.jwt() ->> 'aal';
    EXCEPTION WHEN OTHERS THEN
        v_aal := NULL;
    END;

    IF v_aal IS NULL THEN
        BEGIN
            v_aal := current_setting('request.jwt.claim.aal', true);
        EXCEPTION WHEN OTHERS THEN
            v_aal := NULL;
        END;
    END IF;

    IF v_aal IS DISTINCT FROM 'aal2' THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = v_uid
          AND p.status = 'ACTIVE'
          AND (
              p.role = 'SUPER_ADMIN'::public.user_role_enum
              OR 'SUPER_ADMIN'::public.user_role_enum = ANY(p.roles)
              OR EXISTS (
                  SELECT 1
                  FROM public.admin_role_permissions arp
                  WHERE arp.permission = p_permission
                    AND (arp.role = p.role OR arp.role = ANY(p.roles))
              )
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.require_admin_permission_aal2(p_permission TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.has_admin_permission(p_permission) THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: Permission % with MFA AAL2 is required.', p_permission;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.require_finance_admin_aal2()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 FINANCE_ADMIN_REQUIRED: Finance admin or Super-Admin authorization with MFA AAL2 is required.';
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_admin_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_admin_permission_aal2(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_finance_admin_aal2() TO authenticated, service_role;

-- 4. Tighten protect_profile_privileged_fields (SECURITY INVOKER trigger) to require staff.manage
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
       OR public.has_admin_permission('staff.manage') THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION '403 Forbidden: You cannot modify your platform role.';
    END IF;
    IF NEW.roles IS DISTINCT FROM OLD.roles THEN
        RAISE EXCEPTION '403 Forbidden: You cannot modify your role list.';
    END IF;
    IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
        RAISE EXCEPTION '403 Forbidden: You cannot modify your account type.';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '403 Forbidden: You cannot modify your account status.';
    END IF;
    IF NEW.is_phone_verified IS DISTINCT FROM OLD.is_phone_verified THEN
        RAISE EXCEPTION '403 Forbidden: Phone verification status must be updated via server.';
    END IF;
    IF NEW.is_email_verified IS DISTINCT FROM OLD.is_email_verified THEN
        RAISE EXCEPTION '403 Forbidden: Email verification status must be updated via server.';
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- 5. Current caller's admin roles & permissions (for UI gating)
CREATE OR REPLACE FUNCTION public.get_my_admin_permissions()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof RECORD;
    v_aal TEXT;
    v_perms TEXT[] := ARRAY[]::TEXT[];
    v_roles TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('is_staff', FALSE, 'roles', '[]'::jsonb, 'permissions', '[]'::jsonb, 'aal', NULL);
    END IF;

    BEGIN
        v_aal := auth.jwt() ->> 'aal';
    EXCEPTION WHEN OTHERS THEN
        v_aal := NULL;
    END;
    IF v_aal IS NULL THEN
        BEGIN
            v_aal := current_setting('request.jwt.claim.aal', true);
        EXCEPTION WHEN OTHERS THEN
            v_aal := NULL;
        END;
    END IF;

    SELECT p.role, p.roles, p.status
    INTO v_prof
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR v_prof.status <> 'ACTIVE' THEN
        RETURN jsonb_build_object('is_staff', FALSE, 'roles', '[]'::jsonb, 'permissions', '[]'::jsonb, 'aal', v_aal);
    END IF;

    SELECT COALESCE(array_agg(DISTINCT r::TEXT), ARRAY[]::TEXT[])
    INTO v_roles
    FROM unnest(COALESCE(v_prof.roles, ARRAY[v_prof.role])) AS r
    WHERE r = ANY(ARRAY['SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER']::public.user_role_enum[]);

    IF COALESCE(array_length(v_roles, 1), 0) = 0 THEN
        RETURN jsonb_build_object('is_staff', FALSE, 'roles', '[]'::jsonb, 'permissions', '[]'::jsonb, 'aal', v_aal);
    END IF;

    SELECT COALESCE(array_agg(DISTINCT arp.permission ORDER BY arp.permission), ARRAY[]::TEXT[])
    INTO v_perms
    FROM public.admin_role_permissions arp
    WHERE arp.role::TEXT = ANY(v_roles);

    RETURN jsonb_build_object(
        'is_staff', TRUE,
        'roles', to_jsonb(v_roles),
        'permissions', to_jsonb(v_perms),
        'aal', v_aal
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_admin_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_admin_permissions() TO authenticated;

-- 6. Staff Management RPCs (staff.manage + AAL2 required)
CREATE OR REPLACE FUNCTION public.get_admin_staff_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rows JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_permission_aal2('staff.manage');

    SELECT COALESCE(jsonb_agg(row_obj ORDER BY full_name ASC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT
            p.full_name,
            jsonb_build_object(
                'id', p.id,
                'email', COALESCE(p.email, u.email),
                'full_name', p.full_name,
                'phone', p.phone,
                'role', p.role,
                'roles', to_jsonb(COALESCE(p.roles, ARRAY[p.role])),
                'status', p.status,
                'last_sign_in_at', u.last_sign_in_at,
                'mfa_enabled', EXISTS (
                    SELECT 1 FROM auth.mfa_factors mf
                    WHERE mf.user_id = p.id AND mf.status = 'verified'
                ),
                'created_at', p.created_at
            ) AS row_obj
        FROM public.profiles p
        LEFT JOIN auth.users u ON u.id = p.id
        WHERE p.role = ANY(ARRAY['SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER','ADMIN']::public.user_role_enum[])
           OR p.roles && ARRAY['SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER','ADMIN']::public.user_role_enum[]
    ) q;

    RETURN jsonb_build_object('staff', v_rows);
END;
$$;

CREATE OR REPLACE FUNCTION public._notify_staff_role_change_internal(
    p_target_user_id UUID,
    p_title_en TEXT,
    p_title_sw TEXT,
    p_message_en TEXT,
    p_message_sw TEXT,
    p_announce_super_admins BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sa RECORD;
BEGIN
    INSERT INTO public.notifications (
        user_id, type, category, title_en, title_sw, message_en, message_sw, locale, data
    ) VALUES (
        p_target_user_id, 'ADMIN_ROLE_CHANGED', 'SYSTEM', p_title_en, p_title_sw, p_message_en, p_message_sw, 'en',
        jsonb_build_object('target_user_id', p_target_user_id)
    );

    INSERT INTO public.notification_event_outbox (
        event_type, aggregate_type, aggregate_id, payload, idempotency_key
    ) VALUES (
        'SYSTEM_ANNOUNCEMENT'::public.notification_event_type_enum,
        'USER',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'recipient_user_id', p_target_user_id,
            'title_en', p_title_en,
            'title_sw', p_title_sw,
            'message_en', p_message_en,
            'message_sw', p_message_sw
        ),
        'staff_role_change:' || p_target_user_id::TEXT || ':' || extract(epoch from clock_timestamp())::TEXT
    );

    IF p_announce_super_admins THEN
        FOR v_sa IN
            SELECT id FROM public.profiles
            WHERE status = 'ACTIVE'
              AND id <> p_target_user_id
              AND (role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles))
        LOOP
            INSERT INTO public.notifications (
                user_id, type, category, title_en, title_sw, message_en, message_sw, locale, data
            ) VALUES (
                v_sa.id, 'SECURITY_PRIVILEGED_ROLE_GRANTED', 'SYSTEM',
                'Privileged admin role updated', 'Jukumu nyeti la msimamizi limebadilishwa',
                p_message_en, p_message_sw, 'en',
                jsonb_build_object('target_user_id', p_target_user_id)
            );
        END LOOP;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admin_staff_roles_secure(
    p_user_id UUID,
    p_roles public.user_role_enum[],
    p_reason TEXT DEFAULT 'Staff role update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_target RECORD;
    v_clean_roles public.user_role_enum[];
    v_primary public.user_role_enum;
    v_caller_is_sa BOOLEAN := FALSE;
    v_target_was_sa BOOLEAN := FALSE;
    v_new_is_sa BOOLEAN := FALSE;
    v_remaining_sa INTEGER := 0;
    v_grants_sensitive BOOLEAN := FALSE;
BEGIN
    PERFORM public.require_admin_permission_aal2('staff.manage');

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION '400 INVALID_USER: p_user_id is required.';
    END IF;
    IF v_actor IS NOT NULL AND p_user_id = v_actor THEN
        RAISE EXCEPTION '403 SELF_ROLE_CHANGE_FORBIDDEN: You cannot change your own roles.';
    END IF;

    SELECT ARRAY(
        SELECT DISTINCT r
        FROM unnest(COALESCE(p_roles, ARRAY[]::public.user_role_enum[])) AS r
        WHERE r = ANY(ARRAY['SUPER_ADMIN','OPERATIONS','SUPPORT','FINANCE','MODERATOR','ONBOARDING','VIEWER']::public.user_role_enum[])
    ) INTO v_clean_roles;

    IF COALESCE(array_length(v_clean_roles, 1), 0) = 0 THEN
        RAISE EXCEPTION '400 ROLES_REQUIRED: At least one valid staff role is required.';
    END IF;

    SELECT * INTO v_target FROM public.profiles WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 USER_NOT_FOUND: Staff user % not found.', p_user_id;
    END IF;

    IF v_actor IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = v_actor AND status = 'ACTIVE'
              AND (role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles))
        ) INTO v_caller_is_sa;
    ELSE
        v_caller_is_sa := TRUE;
    END IF;

    v_target_was_sa := (v_target.role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(v_target.roles));
    v_new_is_sa     := ('SUPER_ADMIN'::public.user_role_enum = ANY(v_clean_roles));

    IF (v_target_was_sa <> v_new_is_sa) AND NOT v_caller_is_sa THEN
        RAISE EXCEPTION '403 SUPER_ADMIN_REQUIRED: Only a SUPER_ADMIN can grant or remove the SUPER_ADMIN role.';
    END IF;

    IF v_target_was_sa AND NOT v_new_is_sa THEN
        SELECT COUNT(*) INTO v_remaining_sa
        FROM public.profiles
        WHERE id <> p_user_id
          AND status = 'ACTIVE'
          AND (role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles));
        IF v_remaining_sa < 1 THEN
            RAISE EXCEPTION '409 LAST_SUPER_ADMIN_FORBIDDEN: Cannot remove SUPER_ADMIN from the last active Super Admin.';
        END IF;
    END IF;

    v_primary := CASE
        WHEN 'SUPER_ADMIN'::public.user_role_enum = ANY(v_clean_roles) THEN 'SUPER_ADMIN'::public.user_role_enum
        ELSE v_clean_roles[1]
    END;

    SELECT EXISTS (
        SELECT 1 FROM public.admin_role_permissions arp
        WHERE arp.role = ANY(v_clean_roles)
          AND arp.permission IN ('finance.approve', 'staff.manage')
    ) INTO v_grants_sensitive;

    UPDATE public.profiles
    SET role = v_primary,
        roles = v_clean_roles,
        account_type = CASE WHEN v_new_is_sa THEN 'SUPER_ADMIN' ELSE 'ADMIN' END,
        updated_at = timezone('utc', now())
    WHERE id = p_user_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_actor::TEXT, 'service_role'),
        'UPDATE_ADMIN_STAFF_ROLES',
        'USER',
        p_user_id::TEXT,
        jsonb_build_object(
            'previous_roles', v_target.roles,
            'new_roles', v_clean_roles,
            'reason', COALESCE(NULLIF(trim(p_reason), ''), 'Staff role update')
        )
    );

    PERFORM public._notify_staff_role_change_internal(
        p_user_id,
        'Your admin roles were updated',
        'Majukumu yako ya usimamizi yamebadilishwa',
        'Updated staff roles for ' || COALESCE(v_target.email, v_target.full_name) || ': ' || array_to_string(v_clean_roles::TEXT[], ', '),
        'Majukumu mapya kwa ' || COALESCE(v_target.email, v_target.full_name) || ': ' || array_to_string(v_clean_roles::TEXT[], ', '),
        v_grants_sensitive
    );

    RETURN jsonb_build_object('success', TRUE, 'user_id', p_user_id, 'roles', to_jsonb(v_clean_roles));
END;
$$;

CREATE OR REPLACE FUNCTION public.set_admin_staff_active_secure(
    p_user_id UUID,
    p_active BOOLEAN,
    p_reason TEXT DEFAULT 'Staff status update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_target RECORD;
    v_caller_is_sa BOOLEAN := FALSE;
    v_target_is_sa BOOLEAN := FALSE;
    v_remaining_sa INTEGER := 0;
    v_new_status TEXT := CASE WHEN COALESCE(p_active, TRUE) THEN 'ACTIVE' ELSE 'SUSPENDED' END;
BEGIN
    PERFORM public.require_admin_permission_aal2('staff.manage');

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION '400 INVALID_USER: p_user_id is required.';
    END IF;
    IF v_actor IS NOT NULL AND p_user_id = v_actor AND NOT COALESCE(p_active, TRUE) THEN
        RAISE EXCEPTION '403 SELF_DEACTIVATE_FORBIDDEN: You cannot deactivate your own account.';
    END IF;

    SELECT * INTO v_target FROM public.profiles WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 USER_NOT_FOUND: Staff user % not found.', p_user_id;
    END IF;

    IF v_actor IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = v_actor AND status = 'ACTIVE'
              AND (role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles))
        ) INTO v_caller_is_sa;
    ELSE
        v_caller_is_sa := TRUE;
    END IF;

    v_target_is_sa := (v_target.role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(v_target.roles));
    IF v_target_is_sa AND NOT v_caller_is_sa THEN
        RAISE EXCEPTION '403 SUPER_ADMIN_REQUIRED: Only a SUPER_ADMIN can deactivate or reactivate a SUPER_ADMIN.';
    END IF;

    IF v_target_is_sa AND NOT COALESCE(p_active, TRUE) THEN
        SELECT COUNT(*) INTO v_remaining_sa
        FROM public.profiles
        WHERE id <> p_user_id
          AND status = 'ACTIVE'
          AND (role = 'SUPER_ADMIN'::public.user_role_enum OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles));
        IF v_remaining_sa < 1 THEN
            RAISE EXCEPTION '409 LAST_SUPER_ADMIN_FORBIDDEN: Cannot deactivate the last active Super Admin.';
        END IF;
    END IF;

    UPDATE public.profiles
    SET status = v_new_status,
        updated_at = timezone('utc', now())
    WHERE id = p_user_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_actor::TEXT, 'service_role'),
        CASE WHEN COALESCE(p_active, TRUE) THEN 'REACTIVATE_ADMIN_STAFF' ELSE 'DEACTIVATE_ADMIN_STAFF' END,
        'USER',
        p_user_id::TEXT,
        jsonb_build_object('status', v_new_status, 'reason', COALESCE(NULLIF(trim(p_reason), ''), 'Staff status update'))
    );

    PERFORM public._notify_staff_role_change_internal(
        p_user_id,
        CASE WHEN COALESCE(p_active, TRUE) THEN 'Your staff access was reactivated' ELSE 'Your staff access was deactivated' END,
        CASE WHEN COALESCE(p_active, TRUE) THEN 'Ufikiaji wako wa usimamizi umewashwa tena' ELSE 'Ufikiaji wako wa usimamizi umezimwa' END,
        'Staff account status set to ' || v_new_status,
        'Hali ya akaunti yako ya usimamizi ni ' || v_new_status,
        FALSE
    );

    RETURN jsonb_build_object('success', TRUE, 'user_id', p_user_id, 'status', v_new_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_admin_staff_secure(
    p_email TEXT,
    p_full_name TEXT,
    p_roles public.user_role_enum[],
    p_reason TEXT DEFAULT 'Staff invitation'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID;
    v_clean_email TEXT := lower(trim(COALESCE(p_email, '')));
BEGIN
    PERFORM public.require_admin_permission_aal2('staff.manage');

    IF v_clean_email = '' OR position('@' in v_clean_email) = 0 THEN
        RAISE EXCEPTION '400 INVALID_EMAIL: Valid email is required.';
    END IF;

    SELECT id INTO v_uid
    FROM public.profiles
    WHERE lower(email) = v_clean_email
    LIMIT 1;

    IF v_uid IS NULL THEN
        RAISE EXCEPTION '404 INVITE_USER_NOT_FOUND: No existing account for %. Use admin-staff-invite to send an email invitation.', v_clean_email;
    END IF;

    RETURN public.update_admin_staff_roles_secure(
        p_user_id => v_uid,
        p_roles => p_roles,
        p_reason => COALESCE(NULLIF(trim(p_reason), ''), 'Staff invitation for ' || COALESCE(NULLIF(trim(p_full_name), ''), v_clean_email))
    );
END;
$$;

-- Recreate change_platform_role (from 20260927000200) to require staff.manage + AAL2
CREATE OR REPLACE FUNCTION public.change_platform_role(
    p_target_user_id UUID,
    p_new_role user_role_enum,
    p_new_account_type VARCHAR(30)
)
RETURNS JSONB AS $$
BEGIN
    PERFORM public.require_admin_permission_aal2('staff.manage');

    IF auth.uid() IS NOT NULL AND p_target_user_id = auth.uid() THEN
        RAISE EXCEPTION '403 SELF_ROLE_CHANGE_FORBIDDEN: You cannot change your own role.';
    END IF;

    IF (p_new_role = 'SUPER_ADMIN' OR p_new_account_type = 'SUPER_ADMIN') AND NOT public.is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 SUPER_ADMIN_REQUIRED: Only a Super Admin can promote a user to Super Admin.';
    END IF;

    UPDATE public.profiles
    SET role = p_new_role,
        roles = ARRAY[p_new_role],
        account_type = p_new_account_type,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (auth.uid(), 'CHANGE_ROLE', 'USER', p_target_user_id::text, jsonb_build_object('new_role', p_new_role, 'new_account_type', p_new_account_type));

    RETURN jsonb_build_object('success', TRUE, 'user_id', p_target_user_id, 'role', p_new_role);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.get_admin_staff_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_staff_list() TO authenticated;
REVOKE ALL ON FUNCTION public._notify_staff_role_change_internal(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_admin_staff_roles_secure(UUID, public.user_role_enum[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_staff_roles_secure(UUID, public.user_role_enum[], TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_admin_staff_active_secure(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_admin_staff_active_secure(UUID, BOOLEAN, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.invite_admin_staff_secure(TEXT, TEXT, public.user_role_enum[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_admin_staff_secure(TEXT, TEXT, public.user_role_enum[], TEXT) TO authenticated;
