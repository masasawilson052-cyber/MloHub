-- Migration: 20261212000002_p0_2_cron_jobs_and_health.sql
-- Prompt P0-2 Part 1:
--   a. Safely enable pg_cron (pg_catalog) and pg_net (extensions) when available.
--   b. Single source of truth: public.mlohub_cron_job_definitions() (10 jobs, incl. 14-day history cleanup).
--   c. public.ensure_mlohub_cron_jobs() (SECURITY DEFINER, service_role only, idempotent, checks Vault names only).
--   d. Schedule all 10 jobs at migration end when pg_cron is installed.
--   e. Recreate public.get_admin_system_health_telemetry() from 20261211000012:
--      reads all 10 jobs from definitions, adds NOT_SCHEDULED status, cron_summary, and outbox_http.

-- ============================================================================
-- 1a. ENABLE EXTENSIONS SAFELY WHEN AVAILABLE (Supabase-documented SQL)
-- ============================================================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
        GRANT USAGE ON SCHEMA cron TO postgres;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Skipping pg_cron extension setup: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
        CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Skipping pg_net extension setup: %', SQLERRM;
END $$;

BEGIN;

-- ============================================================================
-- 1b. SINGLE SOURCE OF TRUTH: public.mlohub_cron_job_definitions()
--     Exact commands copied from their originating migrations + 10th cleanup job.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mlohub_cron_job_definitions()
RETURNS TABLE (
    job_name         TEXT,
    schedule_utc     TEXT,
    command          TEXT,
    label_en         TEXT,
    label_sw         TEXT,
    eat_time_label   TEXT,
    interval_minutes INTEGER,
    needs_vault      BOOLEAN
)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT * FROM (VALUES
        (
            'auto-cancel-unaccepted-orders',
            '* * * * *',
            $cmd$
                SELECT public.auto_cancel_unaccepted_orders();
            $cmd$,
            'Accept Timeout Auto-Cancel',
            'Kufuta oda zisizokubaliwa',
            'Every 1 min',
            1,
            FALSE
        ),
        (
            'expire-branch-busy-modes',
            '* * * * *',
            $cmd$
                SELECT public.expire_branch_busy_modes();
            $cmd$,
            'Busy Mode Auto-Off',
            'Kuzima hali ya shughuli',
            'Every 1 min',
            1,
            FALSE
        ),
        (
            'process-notification-outbox',
            '* * * * *',
            $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/process-notification-outbox',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$,
            'Notification Outbox Worker',
            'Kutuma arifa na SMS',
            'Every 1 min',
            1,
            TRUE
        ),
        (
            'mlohub-daily-owner-summary',
            '0 18 * * *',
            $cmd$SELECT public.dispatch_daily_owner_summaries();$cmd$,
            'Daily Owner Summary (21:00 EAT)',
            'Muhtasari wa siku (21:00 EAT)',
            '21:00 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub-new-restaurant-milestones',
            '0 6 * * *',
            $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$,
            'New Restaurant Milestones (09:00 EAT)',
            'Hatua za migahawa mipya (09:00 EAT)',
            '09:00 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub_daily_money_reconciliation_0600_eat',
            '0 3 * * *',
            $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$,
            'Daily Reconciliation (06:00 EAT)',
            'Uhakiki wa fedha (06:00 EAT)',
            '06:00 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub_daily_merchant_settlements_0700_eat',
            '0 4 * * *',
            $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$,
            'Daily Settlements (07:00 EAT)',
            'Malipo ya migahawa (07:00 EAT)',
            '07:00 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub_nightly_restaurant_health',
            '30 0 * * *',
            $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$,
            'Nightly Health Score (03:30 EAT)',
            'Alama ya afya (03:30 EAT)',
            '03:30 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub_nightly_data_retention',
            '30 23 * * *',
            $cmd$SELECT public.run_data_retention_cleanup();$cmd$,
            'Nightly Data Retention (02:30 EAT)',
            'Usafishaji wa data (02:30 EAT)',
            '02:30 EAT',
            1440,
            FALSE
        ),
        (
            'mlohub_cron_history_cleanup',
            '15 0 * * *',
            $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$,
            'Cron History Cleanup (03:15 EAT)',
            'Usafishaji wa kumbukumbu za cron (03:15 EAT)',
            '03:15 EAT',
            1440,
            FALSE
        )
    ) AS defs(
        job_name,
        schedule_utc,
        command,
        label_en,
        label_sw,
        eat_time_label,
        interval_minutes,
        needs_vault
    );
$$;

REVOKE ALL ON FUNCTION public.mlohub_cron_job_definitions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mlohub_cron_job_definitions() TO service_role;

-- ============================================================================
-- 1c. public.ensure_mlohub_cron_jobs()
--     Idempotently unschedules + reschedules all 10 jobs. Never decrypts Vault.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ensure_mlohub_cron_jobs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pg_cron BOOLEAN := FALSE;
    v_pg_net BOOLEAN := FALSE;
    v_has_project_url BOOLEAN := FALSE;
    v_has_worker_secret BOOLEAN := FALSE;
    v_def RECORD;
    v_existing RECORD;
    v_scheduled INTEGER := 0;
    v_expected INTEGER := 0;
    v_missing JSONB := '[]'::jsonb;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
           AND to_regclass('cron.job') IS NOT NULL
    INTO v_pg_cron;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    INTO v_pg_net;

    -- Check Vault entries by NAME only in vault.secrets (never decrypt or return values)
    BEGIN
        IF to_regclass('vault.secrets') IS NOT NULL THEN
            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROJECT_URL')
            INTO v_has_project_url;

            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
            INTO v_has_worker_secret;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_has_project_url := FALSE;
        v_has_worker_secret := FALSE;
    END;

    SELECT COUNT(*)::INTEGER INTO v_expected FROM public.mlohub_cron_job_definitions();

    IF v_pg_cron THEN
        FOR v_def IN SELECT * FROM public.mlohub_cron_job_definitions() LOOP
            FOR v_existing IN
                SELECT j.jobid
                FROM cron.job j
                WHERE j.jobname = v_def.job_name
            LOOP
                PERFORM cron.unschedule(v_existing.jobid);
            END LOOP;

            PERFORM cron.schedule(v_def.job_name, v_def.schedule_utc, v_def.command);
        END LOOP;

        SELECT COUNT(*)::INTEGER
        INTO v_scheduled
        FROM public.mlohub_cron_job_definitions() d
        WHERE EXISTS (
            SELECT 1 FROM cron.job j WHERE j.jobname = d.job_name
        );

        SELECT COALESCE(jsonb_agg(d.job_name ORDER BY d.job_name), '[]'::jsonb)
        INTO v_missing
        FROM public.mlohub_cron_job_definitions() d
        WHERE NOT EXISTS (
            SELECT 1 FROM cron.job j WHERE j.jobname = d.job_name
        );
    ELSE
        SELECT COALESCE(jsonb_agg(d.job_name ORDER BY d.job_name), '[]'::jsonb)
        INTO v_missing
        FROM public.mlohub_cron_job_definitions() d;
    END IF;

    RETURN jsonb_build_object(
        'pg_cron', v_pg_cron,
        'pg_net', v_pg_net,
        'vault', jsonb_build_object(
            'PROJECT_URL', v_has_project_url,
            'NOTIFICATION_WORKER_SECRET', v_has_worker_secret
        ),
        'scheduled', v_scheduled,
        'expected', v_expected,
        'missing', v_missing
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_mlohub_cron_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_mlohub_cron_jobs() TO service_role;

-- ============================================================================
-- 1e. RECREATE: public.get_admin_system_health_telemetry() (from 20261211000012)
--     - Reads all 10 jobs from public.mlohub_cron_job_definitions()
--     - Adds NOT_SCHEDULED status (red) when cron.job has no row
--     - Adds cron_summary and outbox_http (from net._http_response)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_system_health_telemetry()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_crons JSONB := '[]'::jsonb;
    v_cron_rec RECORD;
    v_pg_cron_installed BOOLEAN := FALSE;
    v_pg_net_installed BOOLEAN := FALSE;
    v_has_project_url BOOLEAN := FALSE;
    v_has_worker_secret BOOLEAN := FALSE;
    v_vault_ready BOOLEAN := FALSE;
    v_scheduled_count INTEGER := 0;
    v_expected_count INTEGER := 0;
    v_is_scheduled BOOLEAN := FALSE;
    v_last_cron_success TIMESTAMPTZ;
    v_last_hb TIMESTAMPTZ;
    v_last_success TIMESTAMPTZ;
    v_last_error TEXT;
    v_missed_runs INTEGER;
    v_cron_status TEXT;
    v_outbox JSONB;
    v_outbox_http JSONB;
    v_http_last_status INTEGER := NULL;
    v_http_last_error TEXT := NULL;
    v_http_failures_1h INTEGER := 0;
    v_payments_30m JSONB;
    v_open_incidents JSONB;
    v_top_errors_24h JSONB;
    v_errors_24h_total INTEGER := 0;
    v_has_cron_red BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
           AND to_regclass('cron.job') IS NOT NULL
    INTO v_pg_cron_installed;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    INTO v_pg_net_installed;

    BEGIN
        IF to_regclass('vault.secrets') IS NOT NULL THEN
            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROJECT_URL')
            INTO v_has_project_url;

            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
            INTO v_has_worker_secret;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_has_project_url := FALSE;
        v_has_worker_secret := FALSE;
    END;

    v_vault_ready := (v_has_project_url AND v_has_worker_secret);

    FOR v_cron_rec IN
        SELECT * FROM public.mlohub_cron_job_definitions()
    LOOP
        v_expected_count := v_expected_count + 1;
        v_is_scheduled := FALSE;
        v_last_cron_success := NULL;
        v_last_hb := NULL;
        v_last_error := NULL;

        IF v_pg_cron_installed THEN
            BEGIN
                SELECT EXISTS (
                    SELECT 1 FROM cron.job j WHERE j.jobname = v_cron_rec.job_name
                ) INTO v_is_scheduled;

                IF v_is_scheduled THEN
                    v_scheduled_count := v_scheduled_count + 1;
                END IF;

                SELECT MAX(d.end_time)
                INTO v_last_cron_success
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status = 'succeeded';

                SELECT d.return_message
                INTO v_last_error
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status <> 'succeeded'
                ORDER BY d.start_time DESC
                LIMIT 1;
            EXCEPTION WHEN OTHERS THEN
                v_is_scheduled := FALSE;
                v_last_cron_success := NULL;
            END;
        END IF;

        SELECT
            CASE WHEN swh.status IN ('HEALTHY', 'OK') THEN swh.last_heartbeat ELSE NULL END,
            COALESCE(v_last_error, swh.details->>'last_error')
        INTO v_last_hb, v_last_error
        FROM public.system_worker_heartbeats swh
        WHERE swh.worker_name = v_cron_rec.job_name;

        v_last_success := GREATEST(v_last_cron_success, v_last_hb);
        IF v_last_success IS NULL THEN
            v_last_success := COALESCE(v_last_cron_success, v_last_hb);
        END IF;

        IF NOT v_is_scheduled THEN
            v_missed_runs := 0;
            v_cron_status := 'NOT_SCHEDULED';
            v_has_cron_red := TRUE;
        ELSIF v_last_success IS NULL THEN
            v_missed_runs := 2;
            v_cron_status := 'RED';
            v_has_cron_red := TRUE;
        ELSE
            v_missed_runs := GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (v_now - v_last_success)) / 60.0 / v_cron_rec.interval_minutes)::INTEGER
            );
            IF v_missed_runs >= 2 THEN
                v_cron_status := 'RED';
                v_has_cron_red := TRUE;
            ELSIF v_missed_runs = 1 THEN
                v_cron_status := 'AMBER';
            ELSE
                v_cron_status := 'GREEN';
            END IF;
        END IF;

        v_crons := v_crons || jsonb_build_array(
            jsonb_build_object(
                'job_name', v_cron_rec.job_name,
                'label_en', v_cron_rec.label_en,
                'label_sw', v_cron_rec.label_sw,
                'schedule_utc', v_cron_rec.schedule_utc,
                'eat_time_label', v_cron_rec.eat_time_label,
                'expected_interval_minutes', v_cron_rec.interval_minutes,
                'needs_vault', v_cron_rec.needs_vault,
                'is_scheduled', v_is_scheduled,
                'last_success_at', v_last_success,
                'missed_runs', v_missed_runs,
                'status', v_cron_status,
                'last_error', v_last_error
            )
        );
    END LOOP;

    -- Inspect last pg_net outbox HTTP response when pg_net is installed
    IF v_pg_net_installed THEN
        BEGIN
            IF to_regclass('net._http_response') IS NOT NULL THEN
                SELECT r.status_code, COALESCE(r.error_msg, CASE WHEN r.status_code >= 400 THEN left(COALESCE(r.content, ''), 200) ELSE NULL END)
                INTO v_http_last_status, v_http_last_error
                FROM net._http_response r
                ORDER BY r.created DESC
                LIMIT 1;

                SELECT COUNT(*)::INTEGER
                INTO v_http_failures_1h
                FROM net._http_response r
                WHERE r.created >= (v_now - INTERVAL '1 hour')
                  AND (r.status_code IS NULL OR r.status_code >= 400 OR r.error_msg IS NOT NULL);
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_http_last_status := NULL;
            v_http_last_error := NULL;
            v_http_failures_1h := 0;
        END;
    END IF;

    v_outbox_http := jsonb_build_object(
        'last_status_code', v_http_last_status,
        'last_error', v_http_last_error,
        'failures_1h', v_http_failures_1h
    );

    SELECT jsonb_build_object(
        'pending_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PENDING'),
        'processing_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PROCESSING'),
        'failed_last_hour', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER') AND created_at >= (v_now - INTERVAL '1 hour')),
        'dead_letter_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'DEAD_LETTER'),
        'sms_failures_last_hour', (
            (SELECT COUNT(*)::INTEGER FROM public.sms_logs WHERE UPPER(COALESCE(status, '')) IN ('FAILED', 'ERROR', 'UNDELIVERED') AND created_at >= (v_now - INTERVAL '1 hour'))
            +
            (SELECT COUNT(*)::INTEGER FROM public.notification_deliveries WHERE channel::TEXT = 'SMS' AND status::TEXT IN ('FAILED', 'PERMANENTLY_FAILED') AND created_at >= (v_now - INTERVAL '1 hour'))
        )
    ) INTO v_outbox;

    WITH recent_payments AS (
        SELECT
            COALESCE(NULLIF(trim(method_code), ''), payment_method::TEXT, 'UNKNOWN') AS method_key,
            status::TEXT AS pay_status
        FROM public.payments
        WHERE created_at >= (v_now - INTERVAL '30 minutes')
    ),
    by_method AS (
        SELECT
            method_key,
            COUNT(*)::INTEGER AS total_attempts,
            COUNT(*) FILTER (WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::INTEGER AS failed_count
        FROM recent_payments
        GROUP BY method_key
    )
    SELECT jsonb_build_object(
        'total_attempts', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments), 0),
        'failed_count', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED')), 0),
        'error_rate_pct', CASE
            WHEN (SELECT COUNT(*) FROM recent_payments) = 0 THEN 0
            ELSE ROUND(((SELECT COUNT(*) FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::NUMERIC / (SELECT COUNT(*) FROM recent_payments)::NUMERIC) * 100.0, 1)
        END,
        'by_method', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'method', bm.method_key,
                    'total_attempts', bm.total_attempts,
                    'failed_count', bm.failed_count,
                    'error_rate_pct', CASE WHEN bm.total_attempts = 0 THEN 0 ELSE ROUND((bm.failed_count::NUMERIC / bm.total_attempts::NUMERIC) * 100.0, 1) END
                ) ORDER BY bm.failed_count DESC, bm.method_key ASC
            ) FROM by_method bm),
            '[]'::jsonb
        )
    ) INTO v_payments_30m;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason
            ) ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    -- Top client errors in the last 24h (grouped by fingerprint)
    SELECT COUNT(*)::INTEGER
    INTO v_errors_24h_total
    FROM public.client_error_events
    WHERE created_at >= (v_now - INTERVAL '24 hours');

    WITH grouped AS (
        SELECT
            fingerprint,
            MAX(message) AS message,
            MAX(route) AS route,
            MAX(platform) AS platform,
            COUNT(*)::INTEGER AS occurrences,
            COUNT(DISTINCT device_hash)::INTEGER AS affected_devices,
            MAX(created_at) AS last_seen_at
        FROM public.client_error_events
        WHERE created_at >= (v_now - INTERVAL '24 hours')
        GROUP BY fingerprint
        ORDER BY COUNT(*) DESC, MAX(created_at) DESC
        LIMIT 10
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'fingerprint', g.fingerprint,
                'message', g.message,
                'route', g.route,
                'platform', g.platform,
                'occurrences', g.occurrences,
                'affected_devices', g.affected_devices,
                'last_seen_at', g.last_seen_at
            )
            ORDER BY g.occurrences DESC, g.last_seen_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_top_errors_24h
    FROM grouped g;

    RETURN jsonb_build_object(
        'checked_at', v_now,
        'has_cron_red', v_has_cron_red,
        'cron_summary', jsonb_build_object(
            'scheduled', v_scheduled_count,
            'expected', v_expected_count,
            'pg_cron_installed', v_pg_cron_installed,
            'pg_net_installed', v_pg_net_installed,
            'vault_ready', v_vault_ready,
            'vault', jsonb_build_object(
                'PROJECT_URL', v_has_project_url,
                'NOTIFICATION_WORKER_SECRET', v_has_worker_secret
            )
        ),
        'outbox_http', v_outbox_http,
        'crons', v_crons,
        'outbox', v_outbox,
        'payments_30m', v_payments_30m,
        'open_incidents', v_open_incidents,
        'client_errors_24h_total', v_errors_24h_total,
        'top_client_errors_24h', v_top_errors_24h
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_system_health_telemetry() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_system_health_telemetry() TO authenticated, service_role;

-- ============================================================================
-- 1d. SCHEDULE ALL 10 JOBS NOW WHEN pg_cron EXISTS
-- ============================================================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
       AND to_regclass('cron.job') IS NOT NULL THEN
        PERFORM public.ensure_mlohub_cron_jobs();
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Could not schedule MloHub cron jobs during migration: %', SQLERRM;
END $$;

COMMIT;
