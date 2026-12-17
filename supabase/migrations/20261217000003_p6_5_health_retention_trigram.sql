-- ============================================================================
-- P6-5: Notification Health & Backlog Alert, PDPC Retention (30d/90d/180d),
--       Delivery Cascade Fix (ON DELETE SET NULL), and Profile Trigram Indexes
-- ============================================================================

-- 1. Preserve delivery history at 90 days when 30-day outbox rows are deleted
ALTER TABLE public.notification_deliveries
    DROP CONSTRAINT IF EXISTS notification_deliveries_outbox_event_id_fkey;

ALTER TABLE public.notification_deliveries
    ADD CONSTRAINT notification_deliveries_outbox_event_id_fkey
    FOREIGN KEY (outbox_event_id)
    REFERENCES public.notification_event_outbox(id)
    ON DELETE SET NULL;

-- 2. Retention & profile search indexes
CREATE INDEX IF NOT EXISTS idx_deliveries_created_at
    ON public.notification_deliveries(created_at);

CREATE INDEX IF NOT EXISTS idx_outbox_processed_at
    ON public.notification_event_outbox(processed_at)
    WHERE processing_status = 'PROCESSED';

CREATE INDEX IF NOT EXISTS idx_profiles_full_name_trgm
    ON public.profiles USING gin (full_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_profiles_email_trgm
    ON public.profiles USING gin (email gin_trgm_ops);

-- 3. Staff alert permissions & route for ADMIN_NOTIFICATION_BACKLOG
CREATE OR REPLACE FUNCTION public._staff_alert_permissions(p_event_type TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_event_type
        WHEN 'ADMIN_NEW_APPLICATION'         THEN ARRAY['restaurants.approve']
        WHEN 'ADMIN_SLA_BREACH'              THEN ARRAY['support.view']
        WHEN 'ADMIN_PAYOUTS_PAUSED'          THEN ARRAY['finance.view']
        WHEN 'ADMIN_KITCHEN_OFFLINE'         THEN ARRAY['ops.view']
        WHEN 'ADMIN_CASH_LIMIT_REACHED'      THEN ARRAY['finance.view', 'ops.act']
        WHEN 'ADMIN_RECONCILIATION_MISMATCH' THEN ARRAY['finance.view']
        WHEN 'ADMIN_DAILY_DIGEST'            THEN ARRAY['ops.view']
        WHEN 'ADMIN_NOTIFICATION_BACKLOG'    THEN ARRAY['ops.view']
        ELSE '{}'::TEXT[]
    END;
$$;

CREATE OR REPLACE FUNCTION public._notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN,
    always_deliver BOOLEAN,
    quiet_hours_apply BOOLEAN
)
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT v.category, v.android_channel, v.url_template, v.user_can_mute, v.always_deliver, v.quiet_hours_apply
    FROM (VALUES
        ('ORDER_CREATED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_PREPARING',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_READY',                    'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_OUT_FOR_DELIVERY',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('RESTAURANT_NEW_PAID_ORDER',      'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_PAYMENT_CAPTURED',    'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('BRANCH_AUTO_PAUSED',             'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('KITCHEN_OFFLINE',                'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('FIRST_PAID_ORDER_RECEIVED',      'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('NEW_RESTAURANT_MILESTONE',       'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('APPLICATION_SUBMITTED',          'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_APPROVED',           'RESTAURANT',  'staff',        '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('APPLICATION_CHANGES_REQUESTED',  'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_REJECTED',           'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('RESERVATION_CREATED',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_APPROVAL_REQUIRED',  'RESTAURANT',  'reservations', '/restaurant-portal?tab=more',               FALSE, TRUE,  FALSE),
        ('RESERVATION_AWAITING_DEPOSIT',   'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CONFIRMED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REMINDER',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_SEATED',             'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_COMPLETED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CANCELLED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REJECTED',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_NO_SHOW',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_CREATED',            'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_INVITATION_SENT',    'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_RECEIVED',     'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_ACCEPTED',     'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_READY',              'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('PAYMENT_INITIATED',              'PAYMENT',     'payments',     '/payments',                                 FALSE, FALSE, FALSE),
        ('PAYMENT_CONFIRMED',              'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('PAYMENT_FAILED',                 'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_REQUESTED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_PROCESSED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('SETTLEMENT_GENERATED',           'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('DISPUTE_OPENED',                 'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('REVIEW_SUBMITTED',               'REVIEW',      'staff',        '/restaurant-portal?tab=more',               TRUE,  FALSE, TRUE),
        ('REVIEW_RESPONSE_PUBLISHED',      'REVIEW',      'orders',       '/orders',                                   TRUE,  FALSE, TRUE),
        ('REVIEW_MODERATED',               'REVIEW',      'staff',        '/notifications',                            FALSE, FALSE, FALSE),
        ('SECURITY_LOGIN_ALERT',           'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_PASSWORD_CHANGED',      'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_DEVICE_LINKED',         'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('PROMOTIONAL_CAMPAIGN',           'PROMOTION',   'promotions',   '/explore',                                  TRUE,  FALSE, TRUE),
        ('SYSTEM_ANNOUNCEMENT',            'SYSTEM',      'staff',        '/notifications',                            TRUE,  FALSE, TRUE),
        ('STAFF_INVITATION',               'STAFF',       'staff',        '/auth/staff-invite',                        FALSE, FALSE, FALSE),
        ('ADMIN_NEW_APPLICATION',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLA_BREACH',               'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PAYOUTS_PAUSED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_KITCHEN_OFFLINE',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_CASH_LIMIT_REACHED',       'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_RECONCILIATION_MISMATCH',  'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_NOTIFICATION_BACKLOG',     'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, version, is_active)
VALUES
    ('ADMIN_NOTIFICATION_BACKLOG', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('ADMIN_NOTIFICATION_BACKLOG', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE)
ON CONFLICT (event_type, channel, locale)
DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template  = EXCLUDED.body_template,
    is_active      = TRUE;

-- 4. Notification health metrics RPC (ops.view + AAL2)
CREATE OR REPLACE FUNCTION public.get_notification_health_metrics_secure()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_eat_day_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_oldest_pending_sec INTEGER := 0;
    v_pending_cnt INTEGER := 0;
    v_events_per_min NUMERIC(10,2) := 0;
    v_dead_24h INTEGER := 0;
    v_dead_1h INTEGER := 0;
    v_push_accepted_24h INTEGER := 0;
    v_push_delivered_24h INTEGER := 0;
    v_sms_sent_today INTEGER := 0;
    v_sms_cost_today NUMERIC(12,2) := 0;
    v_hb RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.view');

    SELECT
        COUNT(*) FILTER (WHERE processing_status IN ('PENDING', 'FAILED'))::INTEGER,
        COALESCE(EXTRACT(EPOCH FROM (v_now - MIN(created_at) FILTER (WHERE processing_status IN ('PENDING', 'FAILED'))))::INTEGER, 0),
        ROUND((COUNT(*) FILTER (WHERE created_at >= v_now - INTERVAL '5 minutes'))::NUMERIC / 5.0, 2),
        COUNT(*) FILTER (WHERE processing_status = 'DEAD_LETTER' AND created_at >= v_now - INTERVAL '24 hours')::INTEGER,
        COUNT(*) FILTER (WHERE processing_status = 'DEAD_LETTER' AND created_at >= v_now - INTERVAL '1 hour')::INTEGER
    INTO v_pending_cnt, v_oldest_pending_sec, v_events_per_min, v_dead_24h, v_dead_1h
    FROM public.notification_event_outbox;

    SELECT
        COUNT(*) FILTER (WHERE channel = 'PUSH' AND status IN ('PROVIDER_ACCEPTED', 'SENT', 'PROVIDER_DELIVERED') AND created_at >= v_now - INTERVAL '24 hours')::INTEGER,
        COUNT(*) FILTER (WHERE channel = 'PUSH' AND status = 'PROVIDER_DELIVERED' AND created_at >= v_now - INTERVAL '24 hours')::INTEGER
    INTO v_push_accepted_24h, v_push_delivered_24h
    FROM public.notification_deliveries;

    SELECT
        COUNT(*) FILTER (WHERE status IN ('SENT', 'DELIVERED') AND created_at >= v_eat_day_start)::INTEGER,
        COALESCE(SUM(cost_tzs) FILTER (WHERE status IN ('SENT', 'DELIVERED') AND created_at >= v_eat_day_start), 0)::NUMERIC(12,2)
    INTO v_sms_sent_today, v_sms_cost_today
    FROM public.sms_logs;

    SELECT worker_name, last_heartbeat, status, error_count_last_hour, details
    INTO v_hb
    FROM public.system_worker_heartbeats
    WHERE worker_name = 'process-notification-outbox';

    RETURN jsonb_build_object(
        'pending_count', v_pending_cnt,
        'oldest_pending_age_seconds', GREATEST(0, v_oldest_pending_sec),
        'events_per_minute', v_events_per_min,
        'dead_letters_24h', v_dead_24h,
        'dead_letters_1h', v_dead_1h,
        'push_accepted_24h', v_push_accepted_24h,
        'push_delivered_24h', v_push_delivered_24h,
        'sms_sent_today', v_sms_sent_today,
        'sms_cost_today_tzs', v_sms_cost_today,
        'worker_heartbeat', CASE WHEN v_hb.worker_name IS NULL THEN NULL ELSE jsonb_build_object(
            'worker_name', v_hb.worker_name,
            'last_heartbeat', v_hb.last_heartbeat,
            'status', v_hb.status,
            'error_count_last_hour', v_hb.error_count_last_hour,
            'details', v_hb.details
        ) END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_notification_health_metrics_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_health_metrics_secure() TO authenticated, service_role;

-- 5. Notification backlog staff alert job (once per hour max via dedupe key)
CREATE OR REPLACE FUNCTION public.check_notification_backlog_alert_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_oldest_age_sec INTEGER := 0;
    v_dead_1h INTEGER := 0;
    v_dedupe_key TEXT;
    v_emitted INTEGER := 0;
BEGIN
    SELECT
        COALESCE(EXTRACT(EPOCH FROM (v_now - MIN(created_at) FILTER (WHERE processing_status IN ('PENDING', 'FAILED'))))::INTEGER, 0),
        COUNT(*) FILTER (WHERE processing_status = 'DEAD_LETTER' AND created_at >= v_now - INTERVAL '1 hour')::INTEGER
    INTO v_oldest_age_sec, v_dead_1h
    FROM public.notification_event_outbox;

    IF v_oldest_age_sec > 120 OR v_dead_1h > 20 THEN
        v_dedupe_key := 'notif_backlog:' || to_char(date_trunc('hour', v_now AT TIME ZONE 'Africa/Dar_es_Salaam'), 'YYYYMMDDHH24');
        v_emitted := public._emit_staff_alert_internal(
            p_event_type => 'ADMIN_NOTIFICATION_BACKLOG',
            p_dedupe_key => v_dedupe_key,
            p_title_en   => 'Notification queue backlog',
            p_title_sw   => 'Mrundikano wa foleni ya arifa',
            p_body_en    => format('Oldest pending event: %ss · Dead letters (1h): %s', v_oldest_age_sec, v_dead_1h),
            p_body_sw    => format('Tukio kongwe linalosubiri: sek %s · Zilizoshindikana (1h): %s', v_oldest_age_sec, v_dead_1h),
            p_data       => jsonb_build_object('oldest_pending_age_seconds', v_oldest_age_sec, 'dead_letters_1h', v_dead_1h)
        );
    END IF;

    RETURN jsonb_build_object(
        'oldest_pending_age_seconds', v_oldest_age_sec,
        'dead_letters_1h', v_dead_1h,
        'alert_emitted', v_emitted
    );
END;
$$;

REVOKE ALL ON FUNCTION public.check_notification_backlog_alert_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_notification_backlog_alert_job() TO service_role;

-- 6. PDPC retention job (batches of 5,000; 30d PROCESSED outbox, 90d DEAD_LETTER/FAILED outbox, 90d deliveries, 180d archived_at)
CREATE OR REPLACE FUNCTION public.cleanup_notification_data_job(p_now TIMESTAMPTZ DEFAULT clock_timestamp())
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_batch INTEGER;
    v_outbox_proc INTEGER := 0;
    v_outbox_dead INTEGER := 0;
    v_deliveries INTEGER := 0;
    v_notifs_arch INTEGER := 0;
BEGIN
    LOOP
        WITH del AS (
            SELECT id FROM public.notification_event_outbox
            WHERE processing_status = 'PROCESSED'
              AND COALESCE(processed_at, created_at) < p_now - INTERVAL '30 days'
            LIMIT 5000
        )
        DELETE FROM public.notification_event_outbox o
        USING del WHERE o.id = del.id;
        GET DIAGNOSTICS v_batch = ROW_COUNT;
        v_outbox_proc := v_outbox_proc + v_batch;
        EXIT WHEN v_batch < 5000;
    END LOOP;

    LOOP
        WITH del AS (
            SELECT id FROM public.notification_event_outbox
            WHERE processing_status IN ('DEAD_LETTER', 'FAILED')
              AND created_at < p_now - INTERVAL '90 days'
            LIMIT 5000
        )
        DELETE FROM public.notification_event_outbox o
        USING del WHERE o.id = del.id;
        GET DIAGNOSTICS v_batch = ROW_COUNT;
        v_outbox_dead := v_outbox_dead + v_batch;
        EXIT WHEN v_batch < 5000;
    END LOOP;

    LOOP
        WITH del AS (
            SELECT id FROM public.notification_deliveries
            WHERE created_at < p_now - INTERVAL '90 days'
            LIMIT 5000
        )
        DELETE FROM public.notification_deliveries d
        USING del WHERE d.id = del.id;
        GET DIAGNOSTICS v_batch = ROW_COUNT;
        v_deliveries := v_deliveries + v_batch;
        EXIT WHEN v_batch < 5000;
    END LOOP;

    LOOP
        WITH upd AS (
            SELECT id FROM public.notifications
            WHERE archived_at IS NULL
              AND created_at < p_now - INTERVAL '180 days'
            LIMIT 5000
        )
        UPDATE public.notifications n
        SET archived_at = p_now
        FROM upd WHERE n.id = upd.id;
        GET DIAGNOSTICS v_batch = ROW_COUNT;
        v_notifs_arch := v_notifs_arch + v_batch;
        EXIT WHEN v_batch < 5000;
    END LOOP;

    RETURN jsonb_build_object(
        'outbox_processed_deleted', v_outbox_proc,
        'outbox_dead_failed_deleted', v_outbox_dead,
        'deliveries_deleted', v_deliveries,
        'notifications_archived', v_notifs_arch
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_notification_data_job(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_notification_data_job(TIMESTAMPTZ) TO service_role;

-- 7. Register retention (03:30 EAT = 30 0 * * * UTC) and backlog check (* * * * *) in mlohub_cron_job_definitions (14 jobs)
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
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('cleanup-notification-data', '30 0 * * *', $cmd$SELECT public.cleanup_notification_data_job();$cmd$, 'Notification PDPC Retention (03:30 EAT)', 'Usafishaji wa taarifa za PDPC (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();
