-- Migration: 20261211000004_fix_protect_restaurant_launched_at_trigger.sql
-- Description:
--   Recreates public.protect_restaurant_launched_at() behind trg_protect_restaurant_launched_at
--   following the trigger rule:
--     - NOT SECURITY DEFINER (SECURITY INVOKER so current_user reflects the real caller role)
--     - Allows changes when current_user IN ('postgres', 'supabase_admin', 'service_role')
--       OR public.is_admin(auth.uid())
--     - Raises '403 Forbidden: launched_at can only be changed by MloHub.' on unauthorized change
--     - Keeps trigger name trg_protect_restaurant_launched_at so it still fires alphabetically
--       before trg_restaurant_launched_at (which stamps launched_at on first publish).

BEGIN;

CREATE OR REPLACE FUNCTION public.protect_restaurant_launched_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_user IN ('postgres', 'supabase_admin', 'service_role')
       OR public.is_admin(auth.uid()) THEN
        RETURN NEW;
    END IF;

    IF NEW.launched_at IS DISTINCT FROM OLD.launched_at THEN
        RAISE EXCEPTION '403 Forbidden: launched_at can only be changed by MloHub.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_restaurant_launched_at ON public.restaurants;
CREATE TRIGGER trg_protect_restaurant_launched_at
    BEFORE UPDATE ON public.restaurants
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_restaurant_launched_at();

COMMIT;
