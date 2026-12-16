\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-3 SQL Test Pack: get_server_time() callable by anon and authenticated
-- ============================================================================

DO $$
DECLARE
    v_ts TIMESTAMPTZ;
BEGIN
    SET LOCAL ROLE anon;
    v_ts := public.get_server_time();
    IF v_ts IS NULL THEN
        RAISE EXCEPTION 'FAIL: anon get_server_time() returned NULL';
    END IF;
    RESET ROLE;

    SET LOCAL ROLE authenticated;
    v_ts := public.get_server_time();
    IF v_ts IS NULL THEN
        RAISE EXCEPTION 'FAIL: authenticated get_server_time() returned NULL';
    END IF;
    RESET ROLE;

    RAISE NOTICE 'PASS [1]: get_server_time() returns TIMESTAMPTZ for anon and authenticated';
END $$;

ROLLBACK;
