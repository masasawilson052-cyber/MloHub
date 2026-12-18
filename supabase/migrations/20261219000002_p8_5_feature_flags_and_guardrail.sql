-- P8-5: Guarded Feature Flags, Rollout Bucketing, Admin Control & 10-min Guardrail Job

-- 1. feature_flags table
CREATE TABLE IF NOT EXISTS public.feature_flags (
    key             TEXT PRIMARY KEY,
    description     TEXT NULL,
    enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    rollout_percent INTEGER NOT NULL DEFAULT 0 CHECK (rollout_percent >= 0 AND rollout_percent <= 100),
    guardrails      JSONB NOT NULL DEFAULT '{"max_error_delta_pct": 1.0, "max_p95_delta_pct": 20.0}'::jsonb,
    paused_at       TIMESTAMPTZ NULL,
    paused_reason   TEXT NULL,
    updated_by      UUID NULL REFERENCES auth.users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flags FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.feature_flags TO service_role;

-- 2. Stable bucketing RPC for client & server callers
CREATE OR REPLACE FUNCTION public.get_feature_flags(p_device_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_subject TEXT := COALESCE(auth.uid()::TEXT, NULLIF(trim(COALESCE(p_device_id, '')), ''), 'anon');
    v_res     JSONB := '{}'::jsonb;
    v_row     RECORD;
    v_bucket  INTEGER;
    v_active  BOOLEAN;
BEGIN
    FOR v_row IN
        SELECT key, enabled, rollout_percent, paused_at, paused_reason
        FROM public.feature_flags
        ORDER BY key
    LOOP
        v_bucket := abs(('x' || left(md5(v_row.key || ':' || v_subject), 8))::bit(32)::INTEGER) % 100;
        IF NOT v_row.enabled OR v_row.paused_at IS NOT NULL OR v_row.rollout_percent <= 0 THEN
            v_active := FALSE;
        ELSIF v_row.rollout_percent >= 100 THEN
            v_active := TRUE;
        ELSE
            v_active := (v_bucket < v_row.rollout_percent);
        END IF;

        v_res := v_res || jsonb_build_object(
            v_row.key,
            jsonb_build_object(
                'active', v_active,
                'enabled', v_row.enabled,
                'rollout_percent', v_row.rollout_percent,
                'paused_at', v_row.paused_at,
                'paused_reason', v_row.paused_reason
            )
        );
    END LOOP;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.get_feature_flags(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_feature_flags(TEXT) TO anon, authenticated, service_role;

-- 3. Admin RPCs (SUPER_ADMIN + AAL2 for mutations, ops.view or SUPER_ADMIN for read)
CREATE OR REPLACE FUNCTION public.admin_list_feature_flags_secure()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT (public.has_admin_permission('ops.view') OR public.is_super_admin(auth.uid())) THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view or SUPER_ADMIN required';
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(row_to_json(f) ORDER BY f.key)
        FROM (
            SELECT key, description, enabled, rollout_percent, guardrails, paused_at, paused_reason, updated_by, created_at, updated_at
            FROM public.feature_flags
        ) f
    ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_feature_flags_secure() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_feature_flags_secure() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_feature_flag_secure(
    p_key             TEXT,
    p_enabled         BOOLEAN,
    p_rollout_percent INTEGER,
    p_description     TEXT DEFAULT NULL,
    p_guardrails      JSONB DEFAULT NULL,
    p_unpause         BOOLEAN DEFAULT FALSE,
    p_reason          TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_key   TEXT := NULLIF(trim(COALESCE(p_key, '')), '');
    v_row   public.feature_flags%ROWTYPE;
BEGIN
    IF NOT public.is_super_admin(v_actor) THEN
        RAISE EXCEPTION '403 SUPER_ADMIN_REQUIRED: Only SUPER_ADMIN can update feature flags';
    END IF;
    PERFORM public.require_admin_aal2();

    IF v_key IS NULL THEN
        RAISE EXCEPTION '400 INVALID_FLAG_KEY: key is required';
    END IF;
    IF p_rollout_percent IS NULL OR p_rollout_percent < 0 OR p_rollout_percent > 100 THEN
        RAISE EXCEPTION '400 INVALID_ROLLOUT_PERCENT: rollout_percent must be 0..100';
    END IF;

    INSERT INTO public.feature_flags (
        key, description, enabled, rollout_percent, guardrails, updated_by, updated_at
    ) VALUES (
        v_key,
        p_description,
        COALESCE(p_enabled, FALSE),
        p_rollout_percent,
        COALESCE(p_guardrails, '{"max_error_delta_pct": 1.0, "max_p95_delta_pct": 20.0}'::jsonb),
        v_actor,
        clock_timestamp()
    )
    ON CONFLICT (key) DO UPDATE SET
        description     = COALESCE(EXCLUDED.description, public.feature_flags.description),
        enabled         = EXCLUDED.enabled,
        rollout_percent = EXCLUDED.rollout_percent,
        guardrails      = COALESCE(p_guardrails, public.feature_flags.guardrails),
        paused_at       = CASE WHEN p_unpause THEN NULL ELSE public.feature_flags.paused_at END,
        paused_reason   = CASE WHEN p_unpause THEN NULL ELSE public.feature_flags.paused_reason END,
        updated_by      = v_actor,
        updated_at      = clock_timestamp()
    RETURNING * INTO v_row;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'SET_FEATURE_FLAG',
        'feature_flag',
        v_key,
        jsonb_build_object(
            'enabled', v_row.enabled,
            'rollout_percent', v_row.rollout_percent,
            'unpaused', p_unpause,
            'reason', p_reason
        )
    );

    RETURN row_to_json(v_row)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_feature_flag_secure(TEXT, BOOLEAN, INTEGER, TEXT, JSONB, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_feature_flag_secure(TEXT, BOOLEAN, INTEGER, TEXT, JSONB, BOOLEAN, TEXT) TO authenticated;

-- 4. Staff alert permissions, _notification_route & templates for ADMIN_FLAG_PAUSED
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
        WHEN 'ADMIN_PROMO_BUDGET_80'         THEN ARRAY['promotions.manage', 'finance.view']
        WHEN 'ADMIN_FLAG_PAUSED'             THEN ARRAY['ops.view', 'settings.edit']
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
        ('ADMIN_NOTIFICATION_BACKLOG',     'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PROMO_BUDGET_80',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FLAG_PAUSED',              'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, version, is_active)
VALUES
    ('ADMIN_FLAG_PAUSED', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('ADMIN_FLAG_PAUSED', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE)
ON CONFLICT (event_type, channel, locale)
DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template  = EXCLUDED.body_template,
    is_active      = TRUE;

-- 5. 10-minute guardrail check job
CREATE OR REPLACE FUNCTION public.check_feature_flag_guardrails_job(p_metrics JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now            TIMESTAMPTZ := clock_timestamp();
    v_since          TIMESTAMPTZ := v_now - INTERVAL '1 hour';
    v_flag           RECORD;
    v_m              JSONB;
    v_err_on         NUMERIC;
    v_err_off        NUMERIC;
    v_cerr_on        NUMERIC;
    v_cerr_off       NUMERIC;
    v_p95_on         NUMERIC;
    v_p95_off        NUMERIC;
    v_max_err_delta  NUMERIC;
    v_max_p95_delta  NUMERIC;
    v_reason         TEXT;
    v_paused         INTEGER := 0;
    v_checked        INTEGER := 0;
    v_hour_bucket    TEXT := to_char(v_now AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM-DD-HH24');
BEGIN
    FOR v_flag IN
        SELECT *
        FROM public.feature_flags
        WHERE enabled = TRUE
          AND paused_at IS NULL
          AND rollout_percent > 0
          AND rollout_percent < 100
        ORDER BY key
    LOOP
        v_checked := v_checked + 1;
        v_max_err_delta := COALESCE((v_flag.guardrails->>'max_error_delta_pct')::NUMERIC, 1.0);
        v_max_p95_delta := COALESCE((v_flag.guardrails->>'max_p95_delta_pct')::NUMERIC, 20.0);

        IF p_metrics IS NOT NULL AND p_metrics ? v_flag.key THEN
            v_m := p_metrics->v_flag.key;
            v_err_on   := COALESCE((v_m->>'order_fail_rate_on')::NUMERIC, 0);
            v_err_off  := COALESCE((v_m->>'order_fail_rate_off')::NUMERIC, 0);
            v_cerr_on  := COALESCE((v_m->>'client_error_rate_on')::NUMERIC, 0);
            v_cerr_off := COALESCE((v_m->>'client_error_rate_off')::NUMERIC, 0);
            v_p95_on   := COALESCE((v_m->>'p95_ms_on')::NUMERIC, 0);
            v_p95_off  := COALESCE((v_m->>'p95_ms_off')::NUMERIC, 0);
        ELSE
            -- Compute from analytics_events over the last hour
            SELECT
                COALESCE(
                    (COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit_failed' AND (props->>'flag_on') = 'true')::NUMERIC /
                     NULLIF(COUNT(DISTINCT session_id) FILTER (WHERE event_name IN ('order_submit', 'order_submit_failed') AND (props->>'flag_on') = 'true'), 0)) * 100.0,
                    0
                ),
                COALESCE(
                    (COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit_failed' AND COALESCE(props->>'flag_on', 'false') <> 'true')::NUMERIC /
                     NULLIF(COUNT(DISTINCT session_id) FILTER (WHERE event_name IN ('order_submit', 'order_submit_failed') AND COALESCE(props->>'flag_on', 'false') <> 'true'), 0)) * 100.0,
                    0
                ),
                0,
                0,
                0,
                0
            INTO v_err_on, v_err_off, v_cerr_on, v_cerr_off, v_p95_on, v_p95_off
            FROM public.analytics_events
            WHERE received_at >= v_since
              AND (props->>'flag_key' = v_flag.key OR props->>'flag_key' IS NULL);
        END IF;

        v_reason := NULL;
        IF (v_err_on - v_err_off) > v_max_err_delta THEN
            v_reason := format('order_submit_failed rate +%s pp (on=%s%%, off=%s%%)', round(v_err_on - v_err_off, 2), round(v_err_on, 2), round(v_err_off, 2));
        ELSIF (v_cerr_on - v_cerr_off) > v_max_err_delta THEN
            v_reason := format('client_error rate +%s pp (on=%s%%, off=%s%%)', round(v_cerr_on - v_cerr_off, 2), round(v_cerr_on, 2), round(v_cerr_off, 2));
        ELSIF v_p95_off > 0 AND (((v_p95_on - v_p95_off) / v_p95_off) * 100.0) > v_max_p95_delta THEN
            v_reason := format('create_order_secure p95 +%s%% (on=%sms, off=%sms)', round(((v_p95_on - v_p95_off) / v_p95_off) * 100.0, 1), round(v_p95_on, 0), round(v_p95_off, 0));
        END IF;

        IF v_reason IS NOT NULL THEN
            UPDATE public.feature_flags
            SET paused_at = v_now,
                paused_reason = v_reason,
                updated_at = v_now
            WHERE key = v_flag.key
              AND paused_at IS NULL;

            IF FOUND THEN
                v_paused := v_paused + 1;
                PERFORM public._emit_staff_alert_internal(
                    p_event_type => 'ADMIN_FLAG_PAUSED',
                    p_title_en   => format('Feature flag %s auto-paused', v_flag.key),
                    p_body_en    => v_reason,
                    p_title_sw   => format('Bendera %s imesitishwa kiotomatiki', v_flag.key),
                    p_body_sw    => v_reason,
                    p_dedupe_key => 'flag_paused:' || v_flag.key || ':' || v_hour_bucket,
                    p_data       => jsonb_build_object('flag_key', v_flag.key, 'reason', v_reason, 'url', '/admin')
                );
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('checked', v_checked, 'paused', v_paused);
END;
$$;

REVOKE ALL ON FUNCTION public.check_feature_flag_guardrails_job(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_feature_flag_guardrails_job(JSONB) TO service_role;

-- 6. Recreate mlohub_cron_job_definitions (19 jobs: +mlohub_feature_flag_guardrails)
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
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE),
        ('mlohub_daily_stamp_expiry', '45 0 * * *', $cmd$SELECT public.expire_inactive_stamp_cards_job();$cmd$, 'Loyalty Stamp 90d Expiry (03:45 EAT)', 'Kuisha kwa stempu za uaminifu (03:45 EAT)', '03:45 EAT', 1440, FALSE),
        ('mlohub_daily_promo_reconciliation_0615_eat', '15 3 * * *', $cmd$SELECT public.run_daily_promo_reconciliation_job();$cmd$, 'Daily Promo Reconciliation (06:15 EAT)', 'Uhakiki wa ofa za kila siku (06:15 EAT)', '06:15 EAT', 1440, FALSE),
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE),
        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE),
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();
