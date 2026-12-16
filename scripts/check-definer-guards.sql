-- ============================================================================
-- CI guard (db-replay): no SECURITY DEFINER function may test current_user.
--
-- Inside SECURITY DEFINER, current_user is the function owner (postgres), so a
-- check such as "current_user NOT IN ('postgres', ...)" never blocks anyone.
-- Use auth.role() / is_admin(auth.uid()), is_service_or_scheduler() for jobs,
-- or SECURITY INVOKER for guard triggers.
--
-- Usage: psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/check-definer-guards.sql
-- ============================================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.definer_guard_offenders()
RETURNS TABLE (fn TEXT)
LANGUAGE sql STABLE AS $$
    SELECT p.oid::regprocedure::TEXT
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      AND regexp_replace(
              regexp_replace(p.prosrc, '/\*.*?\*/', '', 'g'),
              '--[^\n]*', '', 'g'
          ) ~* '\mcurrent_user\M'
    ORDER BY 1;
$$;

-- 1. The real check
DO $check$
DECLARE
    v_bad TEXT;
BEGIN
    SELECT string_agg(fn, E'\n  - ') INTO v_bad FROM pg_temp.definer_guard_offenders();
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION E'DEFINER GUARD BYPASS: these SECURITY DEFINER functions test current_user:\n  - %', v_bad;
    END IF;
END $check$;

-- 2. Self-test: plant one bad and two good functions; only the bad one is caught
CREATE FUNCTION public._guard_selftest_bad() RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    IF Current_User NOT IN ('postgres') THEN RAISE EXCEPTION 'never fires'; END IF;
END $$;
CREATE FUNCTION public._guard_selftest_invoker() RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
    IF current_user NOT IN ('postgres') THEN RAISE EXCEPTION 'fires correctly'; END IF;
END $$;
CREATE FUNCTION public._guard_selftest_comment() RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    -- current_user is only mentioned here
    PERFORM 1;
END $$;

DO $selftest$
DECLARE
    v_found TEXT[];
BEGIN
    SELECT array_agg(fn) INTO v_found FROM pg_temp.definer_guard_offenders();
    IF v_found IS DISTINCT FROM ARRAY['_guard_selftest_bad()'] THEN
        RAISE EXCEPTION 'DEFINER GUARD SELF-TEST FAILED: detected %', v_found;
    END IF;
    RAISE NOTICE 'PASS: no SECURITY DEFINER function in public tests current_user.';
END $selftest$;

ROLLBACK;
