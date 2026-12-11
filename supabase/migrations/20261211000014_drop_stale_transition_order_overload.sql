-- ============================================================================
-- MIGRATION: 20261211000014_drop_stale_transition_order_overload.sql
-- Prompt 40 rehearsal catch: drop stale 5-arg overload of
-- public.transition_restaurant_order(varchar, varchar, uuid, int, text)
-- so PostgREST unambiguously resolves the latest 4-arg kitchen-guarded
-- signature (varchar, order_status_enum, text, int) from 20261202000005.
-- ============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.transition_restaurant_order(
    character varying,
    character varying,
    uuid,
    integer,
    text
);

NOTIFY pgrst, 'reload schema';

COMMIT;
