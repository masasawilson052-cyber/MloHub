\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
    v_res1 JSONB;
    v_res2 JSONB;
    v_count INTEGER;
    v_telem JSONB;
    v_missing_status TEXT;
    v_restored JSONB;
    v_auth_blocked BOOLEAN := FALSE;
BEGIN
    -- 1. ensure_mlohub_cron_jobs gives 18 of 18 (P7-4 adds mlohub_process_referral_rewards; P7-5 adds mlohub_daily_stamp_expiry & mlohub_daily_promo_reconciliation_0615_eat; P8-3 adds mlohub_purge_analytics_events_180d)
    -- P8-5 adds mlohub_feature_flag_guardrails (19 jobs total)
    -- P8-6 adds mlohub_slo_burn_alerts (20 jobs total)
    -- P9-5 adds check-order-accept-escalation (21 jobs total)
    -- P9-7 adds mlohub-pilot-daily-digest (22 jobs total)
    -- UI-19 adds mlohub_restaurant_open_alerts (25 jobs total)
    v_res1 := public.ensure_mlohub_cron_jobs();
    IF (v_res1->>'expected')::INTEGER <> 25 THEN
        RAISE EXCEPTION 'FAIL: expected 25 cron definitions, got %', v_res1;
    END IF;
    IF NOT (v_res1->>'pg_cron')::BOOLEAN THEN
        RAISE EXCEPTION 'FAIL: pg_cron extension must be installed on local Supabase, got %', v_res1;
    END IF;
    IF (v_res1->>'scheduled')::INTEGER <> 25 THEN
        RAISE EXCEPTION 'FAIL: expected 25 of 25 scheduled jobs after first ensure, got %', v_res1;
    END IF;

    -- 2. Second call is idempotent and still leaves exactly 25 MloHub jobs
    v_res2 := public.ensure_mlohub_cron_jobs();
    IF (v_res2->>'scheduled')::INTEGER <> 25 THEN
        RAISE EXCEPTION 'FAIL: expected 25 of 25 scheduled jobs after second ensure, got %', v_res2;
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO v_count
    FROM cron.job j
    WHERE j.jobname IN (SELECT job_name FROM public.mlohub_cron_job_definitions());

    IF v_count <> 25 THEN
        RAISE EXCEPTION 'FAIL: expected exactly 25 rows in cron.job for MloHub definitions, got %', v_count;
    END IF;

    -- 3. Unschedule one job -> telemetry reports NOT_SCHEDULED & 24 of 25
    PERFORM cron.unschedule('mlohub_cron_history_cleanup');

    v_telem := public.get_admin_system_health_telemetry();
    IF (v_telem->'cron_summary'->>'scheduled')::INTEGER <> 24 THEN
        RAISE EXCEPTION 'FAIL: expected cron_summary.scheduled = 24 after unschedule, got %', v_telem->'cron_summary';
    END IF;

    SELECT elem->>'status'
    INTO v_missing_status
    FROM jsonb_array_elements(v_telem->'crons') AS elem
    WHERE elem->>'job_name' = 'mlohub_cron_history_cleanup';

    IF v_missing_status IS DISTINCT FROM 'NOT_SCHEDULED' THEN
        RAISE EXCEPTION 'FAIL: expected NOT_SCHEDULED for unscheduled job, got %', v_missing_status;
    END IF;

    -- 4. ensure_mlohub_cron_jobs brings it back to 25 of 25
    v_restored := public.ensure_mlohub_cron_jobs();
    IF (v_restored->>'scheduled')::INTEGER <> 25 THEN
        RAISE EXCEPTION 'FAIL: expected ensure to restore 25 of 25 jobs, got %', v_restored;
    END IF;

    -- 5. authenticated role MUST NOT be able to execute ensure_mlohub_cron_jobs()
    IF has_function_privilege('authenticated', 'public.ensure_mlohub_cron_jobs()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: authenticated role must NOT have EXECUTE on ensure_mlohub_cron_jobs()';
    END IF;
    IF has_function_privilege('anon', 'public.ensure_mlohub_cron_jobs()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon role must NOT have EXECUTE on ensure_mlohub_cron_jobs()';
    END IF;
    IF NOT has_function_privilege('service_role', 'public.ensure_mlohub_cron_jobs()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: service_role must have EXECUTE on ensure_mlohub_cron_jobs()';
    END IF;

    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM public.ensure_mlohub_cron_jobs();
    EXCEPTION WHEN insufficient_privilege THEN
        v_auth_blocked := TRUE;
    END;
    RESET ROLE;

    IF NOT v_auth_blocked THEN
        RAISE EXCEPTION 'FAIL: SET ROLE authenticated was able to execute ensure_mlohub_cron_jobs()';
    END IF;

    RAISE NOTICE 'PASS: All P0-2 cron tests passed (20/20 idempotent, NOT_SCHEDULED detected, restore verified, authenticated blocked, pg_cron=%).', v_res1->>'pg_cron_version';
END $$;

ROLLBACK;
