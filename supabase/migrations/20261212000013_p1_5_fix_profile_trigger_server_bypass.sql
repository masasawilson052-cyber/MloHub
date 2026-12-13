-- ============================================================================
-- PROMPT P1-5 FIX: ALLOW SERVER / AUTH TRIGGERS IN protect_profile_privileged_fields
-- ============================================================================
-- The legacy protect_profile_privileged_fields() from 20260916000003 checked only
-- is_admin(auth.uid()), which is FALSE inside auth.users triggers (auth.uid() IS NULL),
-- blocking trg_sync_auth_user_phone_to_profile when GoTrue confirms a phone.
-- Recreate it (NOT SECURITY DEFINER) allowing postgres / supabase_admin /
-- supabase_auth_admin / service_role OR is_admin(auth.uid()), while still
-- strictly blocking client-side spoofing with 403 Forbidden.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
       OR public.is_admin(auth.uid()) THEN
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
