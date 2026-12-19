-- P8-6: SLO targets, views, slo_status RPC, burn-rate alert job, and cron registration

-- 1. External metrics table (populated by sync-sentry-slos or service_role)
CREATE TABLE IF NOT EXISTS public.slo_external_metrics (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    metric_key   TEXT NOT NULL CHECK (metric_key IN ('crash_free_sessions', 'edge_5xx_rate')),
    window_label TEXT NOT NULL CHECK (window_label IN ('1h', '6h', '24h', '7d', '30d')),
    value        NUMERIC NOT NULL,
    sample_count INTEGER NOT NULL DEFAULT 0,
    bad_count    INTEGER NOT NULL DEFAULT 0,
    source       TEXT NOT NULL DEFAULT 'sentry',
    recorded_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_slo_ext_key_win_rec
    ON public.slo_external_metrics (metric_key, window_label, recorded_at DESC);

ALTER TABLE public.slo_external_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS slo_ext_service_all ON public.slo_external_metrics;
CREATE POLICY slo_ext_service_all ON public.slo_external_metrics
    FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS slo_ext_ops_select ON public.slo_external_metrics;
CREATE POLICY slo_ext_ops_select ON public.slo_external_metrics
    FOR SELECT TO authenticated USING (public.has_admin_permission('ops.view'));

-- 2. Seven SLO views (30-day rolling window)
CREATE OR REPLACE VIEW public.v_slo_order_placement_success AS
WITH submits AS (
    SELECT
        ae.occurred_at,
        ae.props->>'idempotency_key' AS idem_key
    FROM public.analytics_events ae
    WHERE ae.event_name = 'order_submit'
      AND ae.occurred_at >= clock_timestamp() - INTERVAL '30 days'
),
validation_refusals AS (
    SELECT DISTINCT ae.session_id, date_trunc('minute', ae.occurred_at) AS min_bucket
    FROM public.analytics_events ae
    WHERE ae.event_name = 'order_submit_failed'
      AND ae.occurred_at >= clock_timestamp() - INTERVAL '30 days'
      AND (
          ae.props->>'error_code' IN (
              'PRICE_CHANGED', 'ZONE_ORDERS_PAUSED', 'CASH_NOT_ELIGIBLE',
              'DELIVERY_QUOTE_REQUIRED', 'PROMO_EXHAUSTED', 'PROMO_CODE_INVALID'
          )
          OR COALESCE(ae.props->>'error_code', '') LIKE '400%'
          OR COALESCE(ae.props->>'error_code', '') LIKE '403%'
          OR COALESCE(ae.props->>'error_code', '') LIKE '409%'
      )
),
created AS (
    SELECT DISTINCT o.idempotency_key
    FROM public.orders o
    WHERE o.created_at >= clock_timestamp() - INTERVAL '35 days'
      AND o.idempotency_key IS NOT NULL
)
SELECT
    COUNT(*) AS total_submits,
    COUNT(*) FILTER (WHERE c.idempotency_key IS NOT NULL) AS succeeded_count,
    ROUND(
        COALESCE(
            (COUNT(*) FILTER (WHERE c.idempotency_key IS NOT NULL)::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
            100.0
        ),
        3
    ) AS success_pct
FROM submits s
LEFT JOIN created c ON c.idempotency_key = s.idem_key;

CREATE OR REPLACE VIEW public.v_slo_payment_confirmation_p95 AS
SELECT
    COUNT(*) AS sample_count,
    COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (p.confirmed_at - COALESCE(p.paid_at, p.created_at))) > 60.0) AS breach_count,
    ROUND(
        COALESCE(
            percentile_cont(0.95) WITHIN GROUP (
                ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (p.confirmed_at - COALESCE(p.paid_at, p.created_at))))
            )::NUMERIC,
            0
        ),
        2
    ) AS p95_seconds
FROM public.payments p
WHERE p.webhook_verified = TRUE
  AND p.confirmed_at IS NOT NULL
  AND p.confirmed_at >= clock_timestamp() - INTERVAL '30 days';

CREATE OR REPLACE VIEW public.v_slo_restaurant_acceptance_median AS
SELECT
    COUNT(*) AS sample_count,
    COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (o.accepted_at - o.created_at)) / 60.0 > 3.0) AS breach_count,
    ROUND(
        COALESCE(
            percentile_cont(0.5) WITHIN GROUP (
                ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (o.accepted_at - o.created_at)) / 60.0)
            )::NUMERIC,
            0
        ),
        2
    ) AS median_minutes
FROM public.orders o
WHERE o.accepted_at IS NOT NULL
  AND o.created_at >= clock_timestamp() - INTERVAL '30 days'
  AND (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME >= TIME '11:00:00'
  AND (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME < TIME '15:00:00';

CREATE OR REPLACE VIEW public.v_slo_push_delivery_p95 AS
SELECT
    COUNT(*) AS sample_count,
    COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (nd.last_attempt_at - neo.created_at)) > 30.0) AS breach_count,
    ROUND(
        COALESCE(
            percentile_cont(0.95) WITHIN GROUP (
                ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (nd.last_attempt_at - neo.created_at)))
            )::NUMERIC,
            0
        ),
        2
    ) AS p95_seconds
FROM public.notification_deliveries nd
JOIN public.notification_event_outbox neo ON neo.id = nd.outbox_event_id
WHERE nd.channel = 'PUSH'
  AND nd.status IN ('PROVIDER_ACCEPTED', 'SENT', 'PROVIDER_DELIVERED')
  AND nd.last_attempt_at IS NOT NULL
  AND nd.created_at >= clock_timestamp() - INTERVAL '30 days';

CREATE OR REPLACE VIEW public.v_slo_web_lcp_p75 AS
SELECT
    COUNT(*) AS sample_count,
    COUNT(*) FILTER (WHERE ((ae.props->>'value')::NUMERIC / 1000.0) > 2.5) AS breach_count,
    ROUND(
        COALESCE(
            percentile_cont(0.75) WITHIN GROUP (
                ORDER BY ((ae.props->>'value')::NUMERIC / 1000.0)
            )::NUMERIC,
            0
        ),
        3
    ) AS p75_seconds
FROM public.analytics_events ae
WHERE ae.event_name = 'web_vital'
  AND ae.props->>'name' = 'LCP'
  AND (ae.props->>'value') ~ '^[0-9]+(\.[0-9]+)?$'
  AND ae.occurred_at >= clock_timestamp() - INTERVAL '30 days';

CREATE OR REPLACE VIEW public.v_slo_crash_free_sessions AS
SELECT DISTINCT ON (window_label)
    window_label,
    value AS crash_free_pct,
    sample_count,
    bad_count,
    recorded_at
FROM public.slo_external_metrics
WHERE metric_key = 'crash_free_sessions'
ORDER BY window_label, recorded_at DESC;

CREATE OR REPLACE VIEW public.v_slo_edge_5xx_rate AS
SELECT DISTINCT ON (window_label)
    window_label,
    value AS edge_5xx_pct,
    sample_count,
    bad_count,
    recorded_at
FROM public.slo_external_metrics
WHERE metric_key = 'edge_5xx_rate'
ORDER BY window_label, recorded_at DESC;

-- 3. Internal SLO computation across windows ('1h', '6h', '24h', '7d', '30d')
CREATE OR REPLACE FUNCTION public._compute_slo_metrics(p_window TEXT DEFAULT '30d')
RETURNS TABLE (
    slo_key               TEXT,
    label_en              TEXT,
    label_sw              TEXT,
    unit                  TEXT,
    value                 NUMERIC,
    target                NUMERIC,
    comparator            TEXT,
    status                TEXT,
    error_budget_left_pct NUMERIC,
    sample_count          BIGINT,
    bad_count             BIGINT,
    allowed_bad_rate      NUMERIC,
    has_data              BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_win      TEXT := COALESCE(p_window, '30d');
    v_interval INTERVAL;
    v_since    TIMESTAMPTZ;
    v_n        BIGINT;
    v_bad      BIGINT;
    v_val      NUMERIC;
    v_rate     NUMERIC;
    v_budget   NUMERIC;
    v_status   TEXT;
BEGIN
    v_interval := CASE v_win
        WHEN '1h'  THEN INTERVAL '1 hour'
        WHEN '6h'  THEN INTERVAL '6 hours'
        WHEN '24h' THEN INTERVAL '24 hours'
        WHEN '7d'  THEN INTERVAL '7 days'
        WHEN '30d' THEN INTERVAL '30 days'
        ELSE NULL
    END;
    IF v_interval IS NULL THEN
        RAISE EXCEPTION '400 INVALID_WINDOW: p_window must be 1h, 6h, 24h, 7d, or 30d';
    END IF;
    v_since := clock_timestamp() - v_interval;

    -- 1) order_placement_success (>= 99.5%, budget 0.5% = 0.005)
    -- Counts order_created + non-validation order_submit_failed (or order_submit without order_created excluding validation refusals)
    WITH submits AS (
        SELECT ae.id, ae.session_id, ae.occurred_at, ae.props->>'idempotency_key' AS idem_key
        FROM public.analytics_events ae
        WHERE ae.event_name = 'order_submit'
          AND ae.occurred_at >= v_since
    ),
    created AS (
        SELECT DISTINCT o.idempotency_key
        FROM public.orders o
        WHERE o.created_at >= v_since - INTERVAL '1 day'
          AND o.idempotency_key IS NOT NULL
    ),
    refusals AS (
        SELECT ae.session_id, ae.occurred_at
        FROM public.analytics_events ae
        WHERE ae.event_name = 'order_submit_failed'
          AND ae.occurred_at >= v_since
          AND (
              ae.props->>'error_code' IN (
                  'PRICE_CHANGED', 'ZONE_ORDERS_PAUSED', 'CASH_NOT_ELIGIBLE',
                  'DELIVERY_QUOTE_REQUIRED', 'PROMO_EXHAUSTED', 'PROMO_CODE_INVALID'
              )
              OR COALESCE(ae.props->>'error_code', '') LIKE '400%'
              OR COALESCE(ae.props->>'error_code', '') LIKE '403%'
              OR COALESCE(ae.props->>'error_code', '') LIKE '409%'
          )
    ),
    filtered AS (
        SELECT
            s.id,
            (c.idempotency_key IS NOT NULL) AS is_ok
        FROM submits s
        LEFT JOIN created c ON c.idempotency_key = s.idem_key
        WHERE c.idempotency_key IS NOT NULL
           OR NOT EXISTS (
               SELECT 1 FROM refusals r
               WHERE r.session_id = s.session_id
                 AND r.occurred_at BETWEEN s.occurred_at - INTERVAL '5 seconds' AND s.occurred_at + INTERVAL '30 seconds'
           )
    )
    SELECT COUNT(*), COUNT(*) FILTER (WHERE NOT is_ok)
    INTO v_n, v_bad
    FROM filtered;

    IF v_n > 0 THEN
        v_val := ROUND(((v_n - v_bad)::NUMERIC / v_n::NUMERIC) * 100.0, 3);
        v_rate := v_bad::NUMERIC / v_n::NUMERIC;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.005)) * 100.0)), 1);
        v_status := CASE WHEN v_val < 99.5 THEN 'red' WHEN v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_val := NULL; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'order_placement_success', 'Order Placement Success', 'Mafanikio ya Kuweka Oda', '%',
        v_val, 99.5::NUMERIC, '>=', v_status, v_budget, v_n, v_bad, 0.005::NUMERIC, (v_n > 0);

    -- 2) payment_confirmation_p95 (<= 60 s, budget 5% = 0.05)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (p.confirmed_at - COALESCE(p.paid_at, p.created_at))) > 60.0),
        ROUND(percentile_cont(0.95) WITHIN GROUP (
            ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (p.confirmed_at - COALESCE(p.paid_at, p.created_at))))
        )::NUMERIC, 2)
    INTO v_n, v_bad, v_val
    FROM public.payments p
    WHERE p.webhook_verified = TRUE
      AND p.confirmed_at IS NOT NULL
      AND p.confirmed_at >= v_since;

    IF v_n > 0 THEN
        v_rate := v_bad::NUMERIC / v_n::NUMERIC;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.05)) * 100.0)), 1);
        v_status := CASE WHEN v_val > 60.0 THEN 'red' WHEN v_val > 48.0 OR v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_val := NULL; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'payment_confirmation_p95', 'Payment Confirmation p95', 'Uthibitisho wa Malipo p95', 's',
        v_val, 60.0::NUMERIC, '<=', v_status, v_budget, v_n, v_bad, 0.05::NUMERIC, (v_n > 0);

    -- 3) restaurant_acceptance_median (<= 3.0 min, 11:00-15:00 EAT, budget 50% = 0.50)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (o.accepted_at - o.created_at)) / 60.0 > 3.0),
        ROUND(percentile_cont(0.5) WITHIN GROUP (
            ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (o.accepted_at - o.created_at)) / 60.0)
        )::NUMERIC, 2)
    INTO v_n, v_bad, v_val
    FROM public.orders o
    WHERE o.accepted_at IS NOT NULL
      AND o.created_at >= v_since
      AND (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME >= TIME '11:00:00'
      AND (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME < TIME '15:00:00';

    IF v_n > 0 THEN
        v_rate := v_bad::NUMERIC / v_n::NUMERIC;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.50)) * 100.0)), 1);
        v_status := CASE WHEN v_val > 3.0 THEN 'red' WHEN v_val > 2.4 OR v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_val := NULL; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'restaurant_acceptance_median', 'Restaurant Accept Median (11-15 EAT)', 'Muda wa Kukubali Oda (11-15 EAT)', 'min',
        v_val, 3.0::NUMERIC, '<=', v_status, v_budget, v_n, v_bad, 0.50::NUMERIC, (v_n > 0);

    -- 4) push_delivery_p95 (<= 30 s, budget 5% = 0.05)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (nd.last_attempt_at - neo.created_at)) > 30.0),
        ROUND(percentile_cont(0.95) WITHIN GROUP (
            ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (nd.last_attempt_at - neo.created_at)))
        )::NUMERIC, 2)
    INTO v_n, v_bad, v_val
    FROM public.notification_deliveries nd
    JOIN public.notification_event_outbox neo ON neo.id = nd.outbox_event_id
    WHERE nd.channel = 'PUSH'
      AND nd.status IN ('PROVIDER_ACCEPTED', 'SENT', 'PROVIDER_DELIVERED')
      AND nd.last_attempt_at IS NOT NULL
      AND nd.created_at >= v_since;

    IF v_n > 0 THEN
        v_rate := v_bad::NUMERIC / v_n::NUMERIC;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.05)) * 100.0)), 1);
        v_status := CASE WHEN v_val > 30.0 THEN 'red' WHEN v_val > 24.0 OR v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_val := NULL; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'push_delivery_p95', 'Push Delivery p95', 'Uwasilishaji wa Push p95', 's',
        v_val, 30.0::NUMERIC, '<=', v_status, v_budget, v_n, v_bad, 0.05::NUMERIC, (v_n > 0);

    -- 5) web_lcp_p75 (<= 2.5 s, budget 25% = 0.25)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE ((ae.props->>'value')::NUMERIC / 1000.0) > 2.5),
        ROUND(percentile_cont(0.75) WITHIN GROUP (
            ORDER BY ((ae.props->>'value')::NUMERIC / 1000.0)
        )::NUMERIC, 3)
    INTO v_n, v_bad, v_val
    FROM public.analytics_events ae
    WHERE ae.event_name = 'web_vital'
      AND ae.props->>'name' = 'LCP'
      AND (ae.props->>'value') ~ '^[0-9]+(\.[0-9]+)?$'
      AND ae.occurred_at >= v_since;

    IF v_n > 0 THEN
        v_rate := v_bad::NUMERIC / v_n::NUMERIC;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.25)) * 100.0)), 1);
        v_status := CASE WHEN v_val > 2.5 THEN 'red' WHEN v_val > 2.0 OR v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_val := NULL; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'web_lcp_p75', 'Web LCP p75', 'Kasi ya Wavuti LCP p75', 's',
        v_val, 2.5::NUMERIC, '<=', v_status, v_budget, v_n, v_bad, 0.25::NUMERIC, (v_n > 0);

    -- 6) crash_free_sessions (>= 99.8%, budget 0.2% = 0.002)
    SELECT m.sample_count::BIGINT, m.bad_count::BIGINT, m.value
    INTO v_n, v_bad, v_val
    FROM public.slo_external_metrics m
    WHERE m.metric_key = 'crash_free_sessions'
      AND m.window_label = v_win
      AND m.recorded_at >= clock_timestamp() - INTERVAL '2 days'
    ORDER BY m.recorded_at DESC
    LIMIT 1;

    IF v_val IS NOT NULL THEN
        v_n := COALESCE(v_n, 1000);
        v_bad := COALESCE(v_bad, ROUND(v_n * ((100.0 - v_val) / 100.0))::BIGINT);
        v_rate := (100.0 - v_val) / 100.0;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.002)) * 100.0)), 1);
        v_status := CASE WHEN v_val < 99.8 THEN 'red' WHEN v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_n := 0; v_bad := 0; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'crash_free_sessions', 'Crash-Free Sessions', 'Vipindi Visivyoanguka', '%',
        v_val, 99.8::NUMERIC, '>=', v_status, v_budget, v_n, v_bad, 0.002::NUMERIC, (v_val IS NOT NULL);

    -- 7) edge_5xx_rate (<= 0.5%, budget 0.5% = 0.005)
    SELECT m.sample_count::BIGINT, m.bad_count::BIGINT, m.value
    INTO v_n, v_bad, v_val
    FROM public.slo_external_metrics m
    WHERE m.metric_key = 'edge_5xx_rate'
      AND m.window_label = v_win
      AND m.recorded_at >= clock_timestamp() - INTERVAL '2 days'
    ORDER BY m.recorded_at DESC
    LIMIT 1;

    IF v_val IS NOT NULL THEN
        v_n := COALESCE(v_n, 1000);
        v_bad := COALESCE(v_bad, ROUND(v_n * (v_val / 100.0))::BIGINT);
        v_rate := v_val / 100.0;
        v_budget := ROUND(GREATEST(0::NUMERIC, LEAST(100::NUMERIC, (1.0 - (v_rate / 0.005)) * 100.0)), 1);
        v_status := CASE WHEN v_val > 0.5 THEN 'red' WHEN v_budget < 50.0 THEN 'amber' ELSE 'green' END;
    ELSE
        v_n := 0; v_bad := 0; v_budget := 100.0; v_status := 'green';
    END IF;
    RETURN QUERY SELECT 'edge_5xx_rate', 'Edge Function 5xx Rate', 'Hitilafu za Edge 5xx', '%',
        v_val, 0.5::NUMERIC, '<=', v_status, v_budget, v_n, v_bad, 0.005::NUMERIC, (v_val IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public._compute_slo_metrics(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._compute_slo_metrics(TEXT) TO service_role;

-- 4. Public admin RPC: slo_status(p_window) for ops.view
CREATE OR REPLACE FUNCTION public.slo_status(p_window TEXT DEFAULT '30d')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_targets JSONB;
    v_sentry  BOOLEAN;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'slo_key', m.slo_key,
            'label_en', m.label_en,
            'label_sw', m.label_sw,
            'unit', m.unit,
            'value', m.value,
            'target', m.target,
            'comparator', m.comparator,
            'status', m.status,
            'error_budget_left_pct', m.error_budget_left_pct,
            'sample_count', m.sample_count,
            'bad_count', m.bad_count,
            'has_data', m.has_data
        )
    ), '[]'::jsonb)
    INTO v_targets
    FROM public._compute_slo_metrics(p_window) m;

    SELECT EXISTS (
        SELECT 1 FROM public.slo_external_metrics
        WHERE recorded_at >= clock_timestamp() - INTERVAL '48 hours'
    ) INTO v_sentry;

    RETURN jsonb_build_object(
        'window', COALESCE(p_window, '30d'),
        'computed_at', clock_timestamp(),
        'sentry_configured', v_sentry,
        'targets', v_targets
    );
END;
$$;

REVOKE ALL ON FUNCTION public.slo_status(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.slo_status(TEXT) TO authenticated, service_role;

-- 5. Recreate _staff_alert_permissions & _notification_route from 20261219000002 (+ADMIN_SLO_BURN)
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
        WHEN 'ADMIN_SLO_BURN'                THEN ARRAY['ops.view']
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
        ('ADMIN_FLAG_PAUSED',              'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLO_BURN',                 'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, version, is_active)
VALUES
    ('ADMIN_SLO_BURN', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('ADMIN_SLO_BURN', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE)
ON CONFLICT (event_type, channel, locale)
DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template  = EXCLUDED.body_template,
    is_active      = TRUE;

-- 6. 5-minute SLO burn-rate alert job (1h @ 14x fast burn, 6h @ 6x slow burn)
CREATE OR REPLACE FUNCTION public.check_slo_burn_alerts_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now         TIMESTAMPTZ := clock_timestamp();
    v_hour_bucket TEXT := to_char(v_now AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM-DD-HH24');
    v_alerts      INTEGER := 0;
    v_fast_rate   NUMERIC;
    v_slow_rate   NUMERIC;
    v_burn_type   TEXT;
    v_rec         RECORD;
    v_slow        RECORD;
BEGIN
    FOR v_rec IN SELECT * FROM public._compute_slo_metrics('1h') LOOP
        v_burn_type := NULL;
        v_fast_rate := CASE WHEN v_rec.sample_count >= 5 THEN (v_rec.bad_count::NUMERIC / v_rec.sample_count::NUMERIC) ELSE 0 END;

        IF v_rec.sample_count >= 5 AND v_fast_rate >= (14.0 * v_rec.allowed_bad_rate) THEN
            v_burn_type := 'fast_1h_14x';
        ELSE
            SELECT s.sample_count, s.bad_count INTO v_slow
            FROM public._compute_slo_metrics('6h') s
            WHERE s.slo_key = v_rec.slo_key;

            v_slow_rate := CASE WHEN COALESCE(v_slow.sample_count, 0) >= 10 THEN (v_slow.bad_count::NUMERIC / v_slow.sample_count::NUMERIC) ELSE 0 END;
            IF COALESCE(v_slow.sample_count, 0) >= 10 AND v_slow_rate >= (6.0 * v_rec.allowed_bad_rate) THEN
                v_burn_type := 'slow_6h_6x';
            END IF;
        END IF;

        IF v_burn_type IS NOT NULL THEN
            PERFORM public._emit_staff_alert_internal(
                p_event_type => 'ADMIN_SLO_BURN',
                p_dedupe_key => 'slo:' || v_rec.slo_key || ':' || v_hour_bucket,
                p_title_en   => format('SLO burn alert: %s', v_rec.label_en),
                p_title_sw   => format('Tahadhari ya SLO: %s', v_rec.label_sw),
                p_body_en    => format('%s triggered %s (value=%s%s, target %s %s%s)', v_rec.slo_key, v_burn_type, COALESCE(v_rec.value::TEXT, 'n/a'), v_rec.unit, v_rec.comparator, v_rec.target, v_rec.unit),
                p_body_sw    => format('%s imevuka %s (thamani=%s%s, lengo %s %s%s)', v_rec.slo_key, v_burn_type, COALESCE(v_rec.value::TEXT, 'n/a'), v_rec.unit, v_rec.comparator, v_rec.target, v_rec.unit),
                p_data       => jsonb_build_object('slo_key', v_rec.slo_key, 'burn_type', v_burn_type, 'url', '/admin')
            );
            v_alerts := v_alerts + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('checked_at', v_now, 'alerts_evaluated', v_alerts);
END;
$$;

REVOKE ALL ON FUNCTION public.check_slo_burn_alerts_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_slo_burn_alerts_job() TO service_role;

-- 7. Recreate mlohub_cron_job_definitions from 20261219000002 (20 jobs: +mlohub_slo_burn_alerts)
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
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE),
        ('mlohub_slo_burn_alerts', '*/5 * * * *', $cmd$SELECT public.check_slo_burn_alerts_job();$cmd$, 'SLO Burn Alerts (Every 5 min)', 'Tahadhari za SLO (Kila dakika 5)', 'Every 5 min', 5, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();
