-- Local Supabase SQL verification for Prompt P0-2 scheduled jobs & health telemetry.
-- Pinned to 127.0.0.1:54322 by npm run test:p0-2:sql (never run against production).
\set ON_ERROR_STOP on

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
    -- 1. ensure_mlohub_cron_jobs gives 15 of 15 (P6-0 adds check-push-receipts; P6-5 adds cleanup-notification-data & check-notification-backlog; P7-4 adds mlohub_process_referral_rewards)
    v_res1 := public.ensure_mlohub_cron_jobs();
    IF (v_res1->>'expected')::INTEGER <> 15 THEN
        RAISE EXCEPTION 'FAIL: expected 15 cron definitions, got %', v_res1;
    END IF;
    IF NOT (v_res1->>'pg_cron')::BOOLEAN THEN
        RAISE EXCEPTION 'FAIL: pg_cron extension must be installed on local Supabase, got %', v_res1;
    END IF;
    IF (v_res1->>'scheduled')::INTEGER <> 15 THEN
        RAISE EXCEPTION 'FAIL: expected 15 of 15 scheduled jobs after first ensure, got %', v_res1;
    END IF;

    -- 2. Second call is idempotent and still leaves exactly 15 MloHub jobs
    v_res2 := public.ensure_mlohub_cron_jobs();
    IF (v_res2->>'scheduled')::INTEGER <> 15 THEN
        RAISE EXCEPTION 'FAIL: expected 15 of 15 scheduled jobs after second ensure, got %', v_res2;
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO v_count
    FROM cron.job j
    WHERE j.jobname IN (SELECT job_name FROM public.mlohub_cron_job_definitions());

    IF v_count <> 15 THEN
        RAISE EXCEPTION 'FAIL: expected exactly 15 rows in cron.job for MloHub definitions, got %', v_count;
    END IF;

    -- 3. Unschedule one job -> telemetry reports NOT_SCHEDULED & 14 of 15
    PERFORM cron.unschedule('mlohub_cron_history_cleanup');

    v_telem := public.get_admin_system_health_telemetry();
    IF (v_telem->'cron_summary'->>'scheduled')::INTEGER <> 14 THEN
        RAISE EXCEPTION 'FAIL: expected cron_summary.scheduled = 14 after unschedule, got %', v_telem->'cron_summary';
    END IF;

    SELECT elem->>'status'
    INTO v_missing_status
    FROM jsonb_array_elements(v_telem->'crons') AS elem
    WHERE elem->>'job_name' = 'mlohub_cron_history_cleanup';

    IF v_missing_status IS DISTINCT FROM 'NOT_SCHEDULED' THEN
        RAISE EXCEPTION 'FAIL: expected NOT_SCHEDULED for unscheduled job, got %', v_missing_status;
    END IF;

    -- 4. ensure_mlohub_cron_jobs brings it back to 15 of 15
    v_restored := public.ensure_mlohub_cron_jobs();
    IF (v_restored->>'scheduled')::INTEGER <> 15 THEN
        RAISE EXCEPTION 'FAIL: expected ensure to restore 15 of 15 jobs, got %', v_restored;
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

    RAISE NOTICE 'PASS: All P0-2 cron tests passed (14/14 idempotent, NOT_SCHEDULED detected, restore verified, authenticated blocked, pg_cron=%).', v_res1->>'pg_cron_version';
END $$;
