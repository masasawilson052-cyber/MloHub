-- ============================================================================
-- P9-7: Pilot Dashboard RPC, In-App Pilot Feedback, 21:00 EAT Pilot Digest
-- ============================================================================

ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS is_pilot BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_restaurants_is_pilot
    ON public.restaurants(id)
    WHERE is_pilot = TRUE;

-- 1. Pilot dashboard metrics RPC (filtered to restaurants.is_pilot = TRUE)
CREATE OR REPLACE FUNCTION public.get_admin_pilot_dashboard_secure(p_days INTEGER DEFAULT 7)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_days                INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 7), 90));
    v_since               TIMESTAMPTZ := clock_timestamp() - (v_days || ' days')::INTERVAL;
    v_pilot_count         INTEGER := 0;
    v_orders_total        INTEGER := 0;
    v_orders_per_day      NUMERIC(10,2) := 0;
    v_accept_median_sec   INTEGER := NULL;
    v_cancellations       JSONB := '[]'::jsonb;
    v_handoff_total       INTEGER := 0;
    v_handoff_verified    INTEGER := 0;
    v_handoff_pct         NUMERIC(5,1) := 100.0;
    v_sms_escalations     INTEGER := 0;
    v_avg_rating          NUMERIC(3,2) := NULL;
    v_open_cases          INTEGER := 0;
    v_completed_orders    INTEGER := 0;
    v_client_errors_24h   INTEGER := 0;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: ops.view permission required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_pilot_count
    FROM public.restaurants
    WHERE is_pilot = TRUE;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (o.accepted_at - o.created_at))
        ) FILTER (WHERE o.accepted_at IS NOT NULL))::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED' AND COALESCE(o.dining_option, 'Delivery') = 'Delivery')::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED' AND COALESCE(o.dining_option, 'Delivery') = 'Delivery' AND o.handoff_verified = TRUE)::INTEGER
    INTO
        v_orders_total,
        v_completed_orders,
        v_accept_median_sec,
        v_handoff_total,
        v_handoff_verified
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE r.is_pilot = TRUE
      AND o.created_at >= v_since;

    v_orders_per_day := ROUND(v_orders_total::NUMERIC / v_days, 2);
    IF v_handoff_total > 0 THEN
        v_handoff_pct := ROUND((v_handoff_verified::NUMERIC / v_handoff_total) * 100.0, 1);
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('reason_code', t.reason_code, 'count', t.cnt) ORDER BY t.cnt DESC), '[]'::jsonb)
    INTO v_cancellations
    FROM (
        SELECT COALESCE(o.cancellation_reason_code, 'OTHER') AS reason_code, COUNT(*)::INTEGER AS cnt
        FROM public.orders o
        JOIN public.restaurants r ON r.id = o.restaurant_id
        WHERE r.is_pilot = TRUE
          AND o.status = 'CANCELLED'
          AND o.created_at >= v_since
        GROUP BY 1
    ) t;

    SELECT COUNT(*)::INTEGER INTO v_sms_escalations
    FROM public.notification_event_outbox neo
    JOIN public.orders o ON o.id = neo.aggregate_id
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE r.is_pilot = TRUE
      AND neo.event_type = 'ORDER_ACCEPT_ESCALATION'
      AND neo.created_at >= v_since;

    SELECT ROUND(AVG(rv.rating)::NUMERIC, 2) INTO v_avg_rating
    FROM public.reviews rv
    JOIN public.restaurants r ON r.id = rv.restaurant_id
    WHERE r.is_pilot = TRUE
      AND rv.created_at >= v_since;

    SELECT COUNT(*)::INTEGER INTO v_open_cases
    FROM public.support_cases sc
    LEFT JOIN public.restaurants r ON r.id = sc.restaurant_id
    WHERE sc.status NOT IN ('RESOLVED', 'CLOSED')
      AND (COALESCE(r.is_pilot, FALSE) = TRUE OR sc.category = 'PILOT_FEEDBACK');

    SELECT COUNT(*)::INTEGER INTO v_client_errors_24h
    FROM public.client_error_events
    WHERE created_at >= clock_timestamp() - INTERVAL '24 hours';

    RETURN jsonb_build_object(
        'days', v_days,
        'pilot_restaurants_count', v_pilot_count,
        'orders_total', v_orders_total,
        'completed_orders', v_completed_orders,
        'orders_per_day', v_orders_per_day,
        'acceptance_median_seconds', v_accept_median_sec,
        'cancellations_by_reason', v_cancellations,
        'handoff_verified_pct', v_handoff_pct,
        'sms_escalations_count', v_sms_escalations,
        'avg_rating', v_avg_rating,
        'open_support_cases_count', v_open_cases,
        'client_errors_24h', v_client_errors_24h
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_pilot_dashboard_secure(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_pilot_dashboard_secure(INTEGER) TO authenticated, service_role;

-- 2. In-app "Tell us" pilot feedback RPC
CREATE OR REPLACE FUNCTION public.submit_pilot_feedback_secure(
    p_message        TEXT,
    p_screenshot_url TEXT DEFAULT NULL,
    p_app_variant    TEXT DEFAULT 'customer'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_case_id UUID;
    v_rest_id VARCHAR(80);
    v_req_type TEXT := CASE WHEN p_app_variant = 'partner' THEN 'RESTAURANT' ELSE 'CUSTOMER' END;
    v_subject TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF length(trim(COALESCE(p_message, ''))) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: Feedback message must be at least 3 characters.';
    END IF;

    IF p_app_variant = 'partner' THEN
        SELECT rm.restaurant_id INTO v_rest_id
        FROM public.restaurant_members rm
        WHERE rm.user_id = v_uid AND rm.is_active = TRUE
        LIMIT 1;
    END IF;

    v_subject := '[PILOT][' || COALESCE(p_app_variant, 'customer') || '] ' || left(trim(p_message), 120)
        || CASE WHEN NULLIF(trim(COALESCE(p_screenshot_url, '')), '') IS NOT NULL
                THEN ' (screenshot: ' || left(trim(p_screenshot_url), 200) || ')'
                ELSE '' END;

    INSERT INTO public.support_cases (
        case_number, source, source_id, requester_type, requester_user_id,
        restaurant_id, category, subject, priority, status,
        first_response_due_at, resolution_due_at
    ) VALUES (
        'CASE-PLT-' || upper(substr(md5(v_uid::TEXT || ':' || clock_timestamp()::TEXT), 1, 8)),
        'SUPPORT_REQUEST',
        v_uid::TEXT,
        v_req_type,
        v_uid,
        v_rest_id,
        'PILOT_FEEDBACK',
        v_subject,
        'P3',
        'NEW',
        clock_timestamp() + INTERVAL '4 hours',
        clock_timestamp() + INTERVAL '48 hours'
    )
    RETURNING id INTO v_case_id;

    RETURN jsonb_build_object('success', TRUE, 'support_case_id', v_case_id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_pilot_feedback_secure(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_pilot_feedback_secure(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 3. Daily pilot digest at 21:00 EAT
CREATE OR REPLACE FUNCTION public.dispatch_pilot_daily_digest_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_eat_date TEXT := to_char(clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM-DD');
    v_orders   INTEGER := 0;
    v_cases    INTEGER := 0;
BEGIN
    SELECT COUNT(*)::INTEGER INTO v_orders
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE r.is_pilot = TRUE
      AND (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = v_eat_date::DATE;

    SELECT COUNT(*)::INTEGER INTO v_cases
    FROM public.support_cases
    WHERE status NOT IN ('RESOLVED', 'CLOSED')
      AND category = 'PILOT_FEEDBACK';

    PERFORM public._emit_staff_alert_internal(
        'ADMIN_DAILY_DIGEST',
        'pilot_digest:' || v_eat_date,
        'Pilot Daily Digest (' || v_eat_date || ')',
        'Muhtasari wa Majaribio (' || v_eat_date || ')',
        'Pilot restaurants: ' || v_orders || ' orders today, ' || v_cases || ' open pilot feedback cases.',
        'Migahawa ya majaribio: oda ' || v_orders || ' leo, maoni ' || v_cases || ' yanayosubiri.',
        jsonb_build_object('date', v_eat_date, 'orders_today', v_orders, 'open_pilot_cases', v_cases),
        NULL,
        NULL
    );

    RETURN jsonb_build_object('success', TRUE, 'date', v_eat_date, 'orders_today', v_orders, 'open_pilot_cases', v_cases);
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_pilot_daily_digest_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_pilot_daily_digest_job() TO service_role;

-- 4. Recreate mlohub_cron_job_definitions from 20261220000006 + mlohub-pilot-daily-digest (22 jobs total)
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
        ('auto-cancel-unaccepted-orders', '* * * * *', $cmd$SELECT public.auto_cancel_unaccepted_orders();$cmd$, 'Accept Timeout Auto-Cancel', 'Kufuta oda zisizokubaliwa', 'Every 1 min', 1, FALSE),
        ('check-order-accept-escalation', '* * * * *', $cmd$SELECT public.check_order_accept_escalation_job();$cmd$, 'Order Accept SMS Escalation', 'Tahadhari ya SMS ya kukubali oda', 'Every 1 min', 1, FALSE),
        ('expire-branch-busy-modes', '* * * * *', $cmd$SELECT public.expire_branch_busy_modes();$cmd$, 'Busy Mode Auto-Off', 'Kuzima hali ya shughuli', 'Every 1 min', 1, FALSE),
        ('check-notification-backlog', '* * * * *', $cmd$SELECT public.check_notification_backlog_alert_job();$cmd$, 'Notification Backlog Alert', 'Tahadhari ya mrundikano wa arifa', 'Every 1 min', 1, FALSE),
        ('process-notification-outbox', '10 seconds', $cmd$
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
      $cmd$, 'Notification Outbox Worker', 'Kutuma arifa na SMS', 'Every 10 s', 1, TRUE),
        ('check-push-receipts', '*/5 * * * *', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/check-push-receipts',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Expo Push Receipts Check', 'Uhakiki wa risiti za push', 'Every 5 min', 5, TRUE),
        ('mlohub-daily-owner-summary', '0 18 * * *', $cmd$SELECT public.dispatch_daily_owner_summaries();$cmd$, 'Daily Owner Summary (21:00 EAT)', 'Muhtasari wa siku (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-pilot-daily-digest', '0 18 * * *', $cmd$SELECT public.dispatch_pilot_daily_digest_job();$cmd$, 'Pilot Daily Digest (21:00 EAT)', 'Muhtasari wa Majaribio (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('cleanup-notification-data', '30 0 * * *', $cmd$SELECT public.cleanup_notification_data_job();$cmd$, 'Notification PDPC Retention (03:30 EAT)', 'Usafishaji wa taarifa za PDPC (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE),
        ('mlohub_daily_stamp_expiry', '45 0 * * *', $cmd$SELECT public.expire_inactive_stamp_cards_job();$cmd$, 'Loyalty Stamp 90d Expiry (03:45 EAT)', 'Kuisha kwa stempu za uaminifu (03:45 EAT)', '03:45 EAT', 1440, FALSE),
        ('mlohub_daily_promo_reconciliation_0615_eat', '15 3 * * *', $cmd$SELECT public.run_daily_promo_reconciliation_job();$cmd$, 'Daily Promo Reconciliation (06:15 EAT)', 'Uhakiki wa ofa za kila siku (06:15 EAT)', '06:15 EAT', 1440, FALSE),
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE),
        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE),
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE),
        ('mlohub_slo_burn_alerts', '*/5 * * * *', $cmd$SELECT public.check_slo_burn_alerts_job();$cmd$, 'SLO Burn Alerts (Every 5 min)', 'Tahadhari za SLO (Kila dakika 5)', 'Every 5 min', 5, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();
