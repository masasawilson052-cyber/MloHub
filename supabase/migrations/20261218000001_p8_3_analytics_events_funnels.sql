-- ============================================================================
-- P8-3: Analytics Events, Server Order/Payment Funnel, Views & 180d Retention
-- ============================================================================

-- 1. Catalog & Raw Events Tables
CREATE TABLE IF NOT EXISTS public.analytics_event_catalog (
    event_name     TEXT PRIMARY KEY,
    source         TEXT NOT NULL CHECK (source IN ('CLIENT', 'SERVER')),
    allowed_props  TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    description_en TEXT NOT NULL,
    description_sw TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.analytics_event_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS analytics_event_catalog_select_all ON public.analytics_event_catalog;
CREATE POLICY analytics_event_catalog_select_all
    ON public.analytics_event_catalog
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

CREATE TABLE IF NOT EXISTS public.analytics_events (
    id            BIGSERIAL PRIMARY KEY,
    event_name    TEXT NOT NULL REFERENCES public.analytics_event_catalog(event_name),
    occurred_at   TIMESTAMPTZ NOT NULL,
    received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    session_id    UUID NOT NULL,
    device_hash   TEXT NOT NULL,
    user_hash     TEXT NULL,
    app_variant   TEXT NOT NULL,
    app_version   TEXT NOT NULL,
    platform      TEXT NOT NULL,
    route         TEXT NULL,
    lang          TEXT NOT NULL,
    network       TEXT NULL,
    restaurant_id VARCHAR(80) NULL,
    order_id      VARCHAR(80) NULL,
    props         JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred_at
    ON public.analytics_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_event_occurred
    ON public.analytics_events (event_name, occurred_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_device_received
    ON public.analytics_events (device_hash, received_at);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_events FROM anon, authenticated;

-- Daily aggregate tables (retained permanently even after 180d raw purge)
CREATE TABLE IF NOT EXISTS public.analytics_funnel_daily (
    day_eat                    DATE NOT NULL,
    platform                   TEXT NOT NULL,
    app_version                TEXT NOT NULL,
    home_view_sessions         INTEGER NOT NULL DEFAULT 0,
    restaurant_view_sessions   INTEGER NOT NULL DEFAULT 0,
    add_to_cart_sessions       INTEGER NOT NULL DEFAULT 0,
    checkout_start_sessions    INTEGER NOT NULL DEFAULT 0,
    order_submit_sessions      INTEGER NOT NULL DEFAULT 0,
    order_created_sessions     INTEGER NOT NULL DEFAULT 0,
    payment_confirmed_sessions INTEGER NOT NULL DEFAULT 0,
    order_accepted_sessions    INTEGER NOT NULL DEFAULT 0,
    order_completed_sessions   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day_eat, platform, app_version)
);
ALTER TABLE public.analytics_funnel_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_funnel_daily FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.analytics_restaurant_ops_daily (
    day_eat               DATE NOT NULL,
    restaurant_id         VARCHAR(80) NOT NULL,
    median_accept_seconds NUMERIC NOT NULL DEFAULT 0,
    median_ready_minutes  NUMERIC NOT NULL DEFAULT 0,
    total_orders          INTEGER NOT NULL DEFAULT 0,
    cancelled_orders      INTEGER NOT NULL DEFAULT 0,
    cancel_rate_pct       NUMERIC NOT NULL DEFAULT 0,
    cancel_by_reason      JSONB NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (day_eat, restaurant_id)
);
ALTER TABLE public.analytics_restaurant_ops_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_restaurant_ops_daily FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.analytics_search_gaps_daily (
    day_eat           DATE NOT NULL,
    query             TEXT NOT NULL,
    zero_result_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day_eat, query)
);
ALTER TABLE public.analytics_search_gaps_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_search_gaps_daily FROM anon, authenticated;

-- 2. Seed Event Catalog (Single Source of Truth matching config/analyticsEvents.ts)
INSERT INTO public.analytics_event_catalog (event_name, source, allowed_props, description_en, description_sw)
VALUES
    ('app_open', 'CLIENT', ARRAY[]::TEXT[], 'App opened by user', 'Mtumiaji amefungua app'),
    ('home_view', 'CLIENT', ARRAY[]::TEXT[], 'Customer viewed home discovery screen', 'Mteja ametazama ukurasa wa mwanzo'),
    ('search', 'CLIENT', ARRAY['query', 'result_count'], 'Customer searched for food or restaurants', 'Mteja ametafuta chakula au mgahawa'),
    ('search_no_results', 'CLIENT', ARRAY['query'], 'Customer search returned zero results', 'Utafutaji haukupata matokeo'),
    ('restaurant_view', 'CLIENT', ARRAY['restaurant_id'], 'Customer opened a restaurant page', 'Mteja amefungua ukurasa wa mgahawa'),
    ('dish_view', 'CLIENT', ARRAY['restaurant_id', 'menu_item_id'], 'Customer viewed a dish detail', 'Mteja ametazama maelezo ya chakula'),
    ('add_to_cart', 'CLIENT', ARRAY['restaurant_id', 'menu_item_id', 'quantity'], 'Customer added a dish to cart', 'Mteja ameongeza chakula kwenye kikapu'),
    ('cart_view', 'CLIENT', ARRAY['restaurant_id', 'item_count'], 'Customer opened the cart drawer', 'Mteja amefungua kikapu'),
    ('checkout_start', 'CLIENT', ARRAY['restaurant_id', 'fulfillment_type'], 'Customer opened checkout review modal', 'Mteja ameanza hatua ya malipo'),
    ('payment_method_selected', 'CLIENT', ARRAY['method_code'], 'Customer selected a payment method', 'Mteja amechagua njia ya malipo'),
    ('order_submit', 'CLIENT', ARRAY['restaurant_id', 'fulfillment_type', 'method_code'], 'Customer submitted order placement', 'Mteja ametuma oda'),
    ('order_submit_failed', 'CLIENT', ARRAY['error_code'], 'Order submission failed on client', 'Utumaji wa oda umeshindikana'),
    ('offer_applied', 'CLIENT', ARRAY['promotion_code', 'discount_tzs'], 'Promo code or offer applied in cart/checkout', 'Ofa au kuponi imetumika'),
    ('referral_share', 'CLIENT', ARRAY['channel'], 'Customer shared referral code', 'Mteja ameshiriki namba ya rufaa'),
    ('push_open', 'CLIENT', ARRAY['event_type'], 'User opened app from push notification', 'Mtumiaji amefungua arifa ya push'),
    ('web_vital', 'CLIENT', ARRAY['name', 'value', 'rating'], 'Web Core Web Vitals metric', 'Kipimo cha kasi ya wavuti'),
    ('order_created', 'SERVER', ARRAY['fulfillment_type', 'total_tzs'], 'Order created on server', 'Oda imeundwa kwenye seva'),
    ('order_accepted', 'SERVER', ARRAY[]::TEXT[], 'Order accepted by restaurant', 'Oda imekubaliwa na mgahawa'),
    ('order_ready', 'SERVER', ARRAY[]::TEXT[], 'Order marked ready', 'Oda iko tayari'),
    ('order_out_for_delivery', 'SERVER', ARRAY[]::TEXT[], 'Order out for delivery', 'Oda iko njiani'),
    ('order_completed', 'SERVER', ARRAY[]::TEXT[], 'Order completed', 'Oda imekamilika'),
    ('order_cancelled', 'SERVER', ARRAY['cancellation_reason_code'], 'Order cancelled', 'Oda imeghairiwa'),
    ('payment_confirmed', 'SERVER', ARRAY['payment_id', 'amount_tzs'], 'Payment confirmed on server', 'Malipo yamethibitishwa kwenye seva')
ON CONFLICT (event_name) DO UPDATE SET
    source = EXCLUDED.source,
    allowed_props = EXCLUDED.allowed_props,
    description_en = EXCLUDED.description_en,
    description_sw = EXCLUDED.description_sw;

-- 3. Server-side User Hash & PII Scrub Helpers
CREATE OR REPLACE FUNCTION public._analytics_hash_user_id(p_user_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_pepper TEXT := NULL;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN NULL;
    END IF;
    BEGIN
        SELECT decrypted_secret INTO v_pepper
        FROM vault.decrypted_secrets
        WHERE name = 'ANALYTICS_USER_PEPPER'
        LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
        v_pepper := NULL;
    END;
    -- No secret in Vault -> no user hash (a pepper written in public source code protects nothing).
    IF v_pepper IS NULL OR length(v_pepper) < 16 THEN
        RETURN NULL;
    END IF;
    RETURN encode(extensions.digest(p_user_id::TEXT || ':' || v_pepper, 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public._analytics_hash_user_id(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._analytics_scrub_text(p_val TEXT, p_max_len INTEGER DEFAULT 80)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT left(
        trim(
            regexp_replace(
                regexp_replace(
                    regexp_replace(
                        COALESCE(p_val, ''),
                        'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',
                        '[token]',
                        'g'
                    ),
                    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',
                    '[email]',
                    'g'
                ),
                '(\+?255[\s-]?\d([\s-]?\d){8}|0[67]\d([\s-]?\d){7}|\+?[0-9]{9,15})',
                '[phone]',
                'g'
            )
        ),
        GREATEST(1, COALESCE(p_max_len, 80))
    );
$$;

-- 4. Client Ingest RPC: track_events_secure
CREATE OR REPLACE FUNCTION public.track_events_secure(p_events JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_count       INTEGER;
    v_uid         UUID := auth.uid();
    v_user_hash   TEXT := NULL;
    v_item        JSONB;
    v_cat         RECORD;
    v_props       JSONB;
    v_clean_props JSONB;
    v_key         TEXT;
    v_val         JSONB;
    v_str_val     TEXT;
    v_dev         TEXT;
    v_dev_counts  RECORD;
    v_existing    INTEGER;
    v_inserted    INTEGER := 0;
    v_session_id  UUID;
    v_occurred_at TIMESTAMPTZ;
BEGIN
    IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
        RAISE EXCEPTION '400 INVALID_EVENTS_PAYLOAD: p_events must be a JSON array';
    END IF;

    v_count := jsonb_array_length(p_events);
    IF v_count = 0 THEN
        RETURN jsonb_build_object('accepted', 0);
    END IF;
    IF v_count > 50 THEN
        RAISE EXCEPTION '400 TOO_MANY_EVENTS: Maximum 50 events per call (got %)', v_count;
    END IF;

    -- Rate limit: max 600 events per device_hash per hour
    FOR v_dev_counts IN
        SELECT COALESCE(NULLIF(trim(e->>'device_hash'), ''), 'unknown') AS dev_hash,
               COUNT(*)::INTEGER AS incoming
        FROM jsonb_array_elements(p_events) AS e
        GROUP BY 1
    LOOP
        SELECT COUNT(*)::INTEGER
        INTO v_existing
        FROM public.analytics_events
        WHERE device_hash = v_dev_counts.dev_hash
          AND received_at >= clock_timestamp() - INTERVAL '1 hour';

        IF v_existing + v_dev_counts.incoming > 600 THEN
            RAISE EXCEPTION '429 RATE_LIMIT_EXCEEDED: Device % exceeded 600 events/hour', v_dev_counts.dev_hash;
        END IF;
    END LOOP;

    IF v_uid IS NOT NULL THEN
        v_user_hash := public._analytics_hash_user_id(v_uid);
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_events)
    LOOP
        SELECT event_name, source, allowed_props
        INTO v_cat
        FROM public.analytics_event_catalog
        WHERE event_name = NULLIF(trim(v_item->>'event_name'), '');

        IF NOT FOUND OR v_cat.source <> 'CLIENT' THEN
            RAISE EXCEPTION '400 UNKNOWN_EVENT: Unknown or server-only event %', COALESCE(v_item->>'event_name', '');
        END IF;

        v_props := COALESCE(v_item->'props', '{}'::jsonb);
        IF jsonb_typeof(v_props) <> 'object' THEN
            v_props := '{}'::jsonb;
        END IF;

        v_clean_props := '{}'::jsonb;
        FOR v_key IN SELECT unnest(v_cat.allowed_props)
        LOOP
            IF v_props ? v_key THEN
                v_val := v_props->v_key;
                IF jsonb_typeof(v_val) = 'string' THEN
                    v_str_val := public._analytics_scrub_text(
                        v_val #>> '{}',
                        CASE WHEN v_key = 'query' THEN 40 ELSE 80 END
                    );
                    v_clean_props := v_clean_props || jsonb_build_object(v_key, v_str_val);
                ELSIF jsonb_typeof(v_val) IN ('number', 'boolean') THEN
                    v_clean_props := v_clean_props || jsonb_build_object(v_key, v_val);
                END IF;
            END IF;
        END LOOP;

        IF octet_length(v_clean_props::TEXT) > 2048 THEN
            RAISE EXCEPTION '400 PROPS_TOO_LARGE: Event props exceed 2 KB';
        END IF;

        v_dev := COALESCE(NULLIF(trim(v_item->>'device_hash'), ''), 'unknown');
        BEGIN
            v_session_id := (v_item->>'session_id')::UUID;
        EXCEPTION WHEN OTHERS THEN
            v_session_id := gen_random_uuid();
        END;

        BEGIN
            v_occurred_at := COALESCE((v_item->>'occurred_at')::TIMESTAMPTZ, clock_timestamp());
        EXCEPTION WHEN OTHERS THEN
            v_occurred_at := clock_timestamp();
        END;

        INSERT INTO public.analytics_events (
            event_name, occurred_at, received_at, session_id, device_hash, user_hash,
            app_variant, app_version, platform, route, lang, network,
            restaurant_id, order_id, props
        ) VALUES (
            v_cat.event_name,
            v_occurred_at,
            clock_timestamp(),
            v_session_id,
            left(v_dev, 80),
            v_user_hash,
            left(COALESCE(NULLIF(trim(v_item->>'app_variant'), ''), 'customer'), 32),
            left(COALESCE(NULLIF(trim(v_item->>'app_version'), ''), 'unknown'), 40),
            left(COALESCE(NULLIF(trim(v_item->>'platform'), ''), 'web'), 20),
            left(public._analytics_scrub_text(v_item->>'route', 80), 80),
            left(COALESCE(NULLIF(trim(v_item->>'lang'), ''), 'en'), 10),
            left(COALESCE(NULLIF(trim(v_item->>'network'), ''), 'unknown'), 20),
            NULLIF(left(trim(COALESCE(v_item->>'restaurant_id', '')), 80), ''),
            NULLIF(left(trim(COALESCE(v_item->>'order_id', '')), 80), ''),
            v_clean_props
        );

        v_inserted := v_inserted + 1;
    END LOOP;

    RETURN jsonb_build_object('accepted', v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.track_events_secure(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_events_secure(JSONB) TO anon, authenticated;

-- 5. Server Order Lifecycle Trigger
CREATE OR REPLACE FUNCTION public._trg_orders_analytics_events_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_event TEXT := NULL;
    v_props JSONB := '{}'::jsonb;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_event := 'order_created';
        v_props := jsonb_build_object(
            'fulfillment_type', COALESCE(NEW.dining_option, 'Delivery'),
            'total_tzs', COALESCE(NEW.total_tzs, 0)
        );
    ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
        CASE NEW.status::TEXT
            WHEN 'ACCEPTED' THEN v_event := 'order_accepted';
            WHEN 'READY' THEN v_event := 'order_ready';
            WHEN 'OUT_FOR_DELIVERY' THEN v_event := 'order_out_for_delivery';
            WHEN 'COMPLETED' THEN v_event := 'order_completed';
            WHEN 'CANCELLED' THEN
                v_event := 'order_cancelled';
                v_props := jsonb_build_object(
                    'cancellation_reason_code',
                    COALESCE(NULLIF(trim(NEW.cancellation_reason_code), ''), 'UNKNOWN')
                );
            ELSE v_event := NULL;
        END CASE;
    END IF;

    -- Analytics is best-effort: it must never block an order insert or status change.
    IF v_event IS NOT NULL THEN
        BEGIN
            INSERT INTO public.analytics_events (
                event_name, occurred_at, session_id, device_hash, user_hash,
                app_variant, app_version, platform, lang, restaurant_id, order_id, props
            ) VALUES (
                v_event,
                clock_timestamp(),
                gen_random_uuid(),
                'server',
                public._analytics_hash_user_id(NEW.user_id),
                'server',
                'server',
                'server',
                'en',
                NEW.restaurant_id,
                NEW.id,
                v_props
            );
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'analytics % skipped for order %: %', v_event, NEW.id, SQLERRM;
        END;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_analytics_events ON public.orders;
CREATE TRIGGER trg_orders_analytics_events
    AFTER INSERT OR UPDATE OF status ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public._trg_orders_analytics_events_fn();

-- 6. Payment Confirmed in finalize_payment_capture_rpc (latest definition + 1 INSERT line)
-- Latest definition of finalize_payment_capture_rpc

CREATE OR REPLACE FUNCTION public.finalize_payment_capture_rpc(
    p_payment_id VARCHAR(80),
    p_provider_reference TEXT,
    p_gateway_reference TEXT,
    p_captured_amount_tzs BIGINT,
    p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment RECORD;
    v_order RECORD;
    v_res RECORD;
    v_batch_id UUID;
    v_food_tzs BIGINT := 0;
    v_service_fee_tzs BIGINT := 0;
    v_delivery_fee_tzs BIGINT := 0;
    v_rest_disc_tzs BIGINT := 0;
    v_plat_disc_tzs BIGINT := 0;
    v_comm_base_tzs BIGINT := 0;
    v_commission_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_rest_gross_credit_tzs BIGINT := 0;
    v_commission_bps INTEGER := 800;
    v_policy_id UUID := NULL;
    v_commission_reason TEXT := 'DEFAULT';
    v_authoritative_total BIGINT := 0;
    v_owed_now BIGINT := 0;
    v_to_receivable BIGINT := 0;
    v_excess_to_payable BIGINT := 0;
    v_receipt_no VARCHAR(30) := NULL;
BEGIN
    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record % not found', p_payment_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.financial_posting_batches
        WHERE idempotency_key = p_idempotency_key
    ) THEN
        RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Payment capture already processed (idempotent)');
    END IF;

    IF v_payment.amount_tzs <> p_captured_amount_tzs THEN
        RAISE EXCEPTION 'Captured amount % does not match recorded payment amount %',
            p_captured_amount_tzs, v_payment.amount_tzs;
    END IF;

    -- Case 0: COMMISSION_SETTLEMENT
    IF v_payment.payment_type = 'COMMISSION_SETTLEMENT' THEN
        IF v_payment.restaurant_id IS NULL THEN
            RAISE EXCEPTION 'COMMISSION_SETTLEMENT payment % missing restaurant_id', v_payment.id;
        END IF;

        SELECT GREATEST(0, COALESCE(SUM(
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
        ), 0))::BIGINT
        INTO v_owed_now
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_payment.restaurant_id
          AND fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum;

        v_to_receivable := LEAST(p_captured_amount_tzs, v_owed_now);
        v_excess_to_payable := p_captured_amount_tzs - v_to_receivable;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('COMMISSION_SETTLEMENT', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
            description, idempotency_key
        ) VALUES (
            v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
            NULL, v_payment.user_id, v_payment.id, p_captured_amount_tzs,
            'DEBIT', 'PROVIDER_RECEIVABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
            'Restaurant commission settlement collected via payment gateway',
            p_idempotency_key || '_debit_prov'
        );

        IF v_to_receivable > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
                v_payment.restaurant_id, v_payment.user_id, v_payment.id, v_to_receivable,
                'CREDIT', 'RESTAURANT_RECEIVABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
                'Commission settlement applied to MloHub receivable',
                p_idempotency_key || '_credit_recv'
            );
        END IF;

        IF v_excess_to_payable > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
                v_payment.restaurant_id, v_payment.user_id, v_payment.id, v_excess_to_payable,
                'CREDIT', 'RESTAURANT_PAYABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
                'Overpayment excess credited to restaurant payable balance',
                p_idempotency_key || '_credit_excess_pay'
            );
        END IF;

        PERFORM public.close_and_verify_posting_batch(v_batch_id);

        UPDATE public.payments
        SET status = 'SUCCESS',
            paid_at = clock_timestamp(),
            webhook_verified = TRUE,
            provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
            provider_reference = COALESCE(p_provider_reference, provider_reference),
            updated_at = clock_timestamp()
        WHERE id = v_payment.id;

        PERFORM public._evaluate_restaurant_cash_debt_limit(v_payment.restaurant_id);

        RETURN jsonb_build_object(
            'success', true,
            'payment_id', v_payment.id,
            'payment_type', 'COMMISSION_SETTLEMENT',
            'batch_id', v_batch_id,
            'applied_to_receivable_tzs', v_to_receivable,
            'excess_to_payable_tzs', v_excess_to_payable,
            'amount_tzs', p_captured_amount_tzs
        );
    END IF;

    -- Case A: Standard Order
    IF v_payment.order_id IS NOT NULL THEN
        SELECT * INTO v_order FROM public.orders WHERE id = v_payment.order_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Linked order % not found', v_payment.order_id; END IF;

        v_food_tzs := v_order.subtotal_tzs;
        v_service_fee_tzs := v_order.service_fee_tzs;
        v_delivery_fee_tzs := COALESCE(v_order.delivery_fee_tzs, 0);
        v_rest_disc_tzs := COALESCE(v_order.restaurant_funded_discount_tzs, 0);
        v_plat_disc_tzs := COALESCE(v_order.platform_funded_discount_tzs, 0);
        v_authoritative_total := v_order.total_tzs;

        SELECT bps, policy_id, reason
        INTO v_commission_bps, v_policy_id, v_commission_reason
        FROM public.resolve_commission_bps(v_order.restaurant_id, v_order.dining_option, v_order.created_at);

        v_commission_bps := COALESCE(v_commission_bps, 800);
        v_commission_reason := COALESCE(v_commission_reason, 'DEFAULT');
        v_comm_base_tzs := GREATEST(0, v_food_tzs - v_rest_disc_tzs);
        v_commission_tzs := (v_comm_base_tzs * v_commission_bps + 5000) / 10000;
        v_net_payable_tzs := GREATEST(0, v_food_tzs - v_rest_disc_tzs - v_commission_tzs + v_delivery_fee_tzs);
        v_rest_gross_credit_tzs := v_net_payable_tzs + v_rest_disc_tzs - v_plat_disc_tzs;

        IF v_authoritative_total <> p_captured_amount_tzs THEN
            RAISE EXCEPTION 'Authoritative order total % does not match captured amount %',
                v_authoritative_total, p_captured_amount_tzs;
        END IF;

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            restaurant_funded_discount_tzs, platform_funded_discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order.id, v_order.restaurant_id, v_payment.id, v_food_tzs,
            v_service_fee_tzs, v_delivery_fee_tzs, v_rest_disc_tzs + v_plat_disc_tzs,
            v_rest_disc_tzs, v_plat_disc_tzs,
            v_commission_tzs, v_net_payable_tzs, v_policy_id,
            v_commission_bps, 'TZS', v_commission_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('PAYMENT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        IF p_captured_amount_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, p_captured_amount_tzs, 'DEBIT', 'PROVIDER_RECEIVABLE', 'ORDER_PAYMENT', v_order.order_number,
                'Customer payment collected via payment gateway', p_idempotency_key || '_debit_prov'
            );
        END IF;

        IF v_rest_gross_credit_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_rest_gross_credit_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'ORDER_PAYMENT', v_order.order_number,
                'Merchant payable entitlement for order food and delivery', p_idempotency_key || '_credit_rest'
            );
        END IF;

        IF (v_commission_tzs + v_service_fee_tzs) > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PLATFORM_COMMISSION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, (v_commission_tzs + v_service_fee_tzs), 'CREDIT', 'PLATFORM_REVENUE', 'ORDER_PAYMENT', v_order.order_number,
                'Platform commission and customer service fee revenue', p_idempotency_key || '_credit_plat'
            );
        END IF;

        IF v_rest_disc_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PROMOTION_RESTAURANT_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_rest_disc_tzs, 'DEBIT', 'RESTAURANT_PAYABLE', 'PROMOTION', v_order.order_number,
                'Restaurant-funded promotion discount deducted from merchant payable', p_idempotency_key || '_debit_rest_promo'
            );
        END IF;

        IF v_plat_disc_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PROMOTION_PLATFORM_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_plat_disc_tzs, 'DEBIT', 'PLATFORM_REVENUE', 'PROMOTION', v_order.order_number,
                'Platform-funded promotion expense', p_idempotency_key || '_debit_plat_promo'
            ), (
                v_batch_id, 'PROMOTION_PLATFORM_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_plat_disc_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'PROMOTION', v_order.order_number,
                'Platform-funded promotion credited to merchant payable', p_idempotency_key || '_credit_rest_promo'
            );
        END IF;

        PERFORM public.close_and_verify_posting_batch(v_batch_id);

        UPDATE public.orders
        SET payment_status = 'SUCCESS', updated_at = clock_timestamp()
        WHERE id = v_order.id;

    -- Case B: Reservation Deposit
    ELSIF v_payment.reservation_id IS NOT NULL THEN
        SELECT * INTO v_res FROM public.reservations WHERE id = v_payment.reservation_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Linked reservation % not found', v_payment.reservation_id; END IF;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('RESERVATION_DEPOSIT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
            description, idempotency_key
        ) VALUES (
            v_batch_id, 'RESERVATION_DEPOSIT_HELD', 'RESERVATION', v_res.id, v_res.restaurant_id, v_payment.user_id,
            v_payment.id, p_captured_amount_tzs, 'DEBIT', 'PROVIDER_RECEIVABLE', 'RESERVATION_DEPOSIT', v_res.id,
            'Reservation deposit captured via provider', p_idempotency_key || '_debit_prov'
        ), (
            v_batch_id, 'RESERVATION_DEPOSIT_HELD', 'RESERVATION', v_res.id, v_res.restaurant_id, v_payment.user_id,
            v_payment.id, p_captured_amount_tzs, 'CREDIT', 'RESERVATION_DEPOSIT_HOLDING', 'RESERVATION_DEPOSIT', v_res.id,
            'Reservation deposit held pending reservation fulfillment', p_idempotency_key || '_credit_holding'
        );

        PERFORM public.close_and_verify_posting_batch(v_batch_id);
    END IF;

    UPDATE public.payments
    SET status = 'SUCCESS',
        paid_at = clock_timestamp(),
        webhook_verified = TRUE,
        provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
        provider_reference = COALESCE(p_provider_reference, provider_reference),
        updated_at = clock_timestamp()
    WHERE id = v_payment.id;

    -- Analytics is best-effort: it must never fail a payment capture.
    IF v_payment.order_id IS NOT NULL THEN
        BEGIN
            INSERT INTO public.analytics_events (event_name, occurred_at, session_id, device_hash, user_hash, app_variant, app_version, platform, lang, restaurant_id, order_id, props) VALUES ('payment_confirmed', clock_timestamp(), gen_random_uuid(), 'server', public._analytics_hash_user_id(v_payment.user_id), 'server', 'server', 'server', 'en', v_payment.restaurant_id, v_payment.order_id, jsonb_build_object('payment_id', v_payment.id, 'amount_tzs', p_captured_amount_tzs));
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'analytics payment_confirmed skipped: %', SQLERRM;
        END;
    END IF;

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(v_payment.id, v_payment.order_id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (v_payment.id, v_payment.order_id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment.id,
        'batch_id', v_batch_id,
        'receipt_number', v_receipt_no,
        'amount_tzs', p_captured_amount_tzs
    );
END;
$$;


-- 7. Views (locked to SECURITY DEFINER RPCs)
CREATE OR REPLACE VIEW public.funnel_daily AS
SELECT
    (occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
    platform,
    app_version,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER AS home_view,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER AS restaurant_view,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER AS add_to_cart,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER AS checkout_start,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER AS order_submit,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER AS order_created,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER AS payment_confirmed,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER AS order_accepted,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER AS order_completed
FROM public.analytics_events
GROUP BY 1, 2, 3;

CREATE OR REPLACE VIEW public.restaurant_ops_daily AS
SELECT
    (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
    o.restaurant_id,
    COALESCE(
        PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (o.accepted_at - o.created_at))
        ) FILTER (WHERE o.accepted_at IS NOT NULL),
        0
    )::NUMERIC(10, 2) AS median_accept_seconds,
    COALESCE(
        PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0
        ) FILTER (WHERE o.ready_at IS NOT NULL AND o.accepted_at IS NOT NULL),
        0
    )::NUMERIC(10, 2) AS median_ready_minutes,
    COUNT(*)::INTEGER AS total_orders,
    COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::INTEGER AS cancelled_orders,
    CASE WHEN COUNT(*) > 0
        THEN ROUND((COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::NUMERIC / COUNT(*)::NUMERIC) * 100, 2)
        ELSE 0
    END AS cancel_rate_pct
FROM public.orders o
GROUP BY 1, 2;

CREATE OR REPLACE VIEW public.search_gaps_daily AS
SELECT
    (occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
    lower(trim(props->>'query')) AS query,
    COUNT(*)::INTEGER AS zero_result_count
FROM public.analytics_events
WHERE event_name = 'search_no_results'
  AND NULLIF(trim(props->>'query'), '') IS NOT NULL
GROUP BY 1, 2;

REVOKE ALL ON public.funnel_daily FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.restaurant_ops_daily FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.search_gaps_daily FROM PUBLIC, anon, authenticated;

-- 8. Admin RPCs (ops.view)
CREATE OR REPLACE FUNCTION public.admin_get_funnel_daily_secure(
    p_from          DATE DEFAULT NULL,
    p_to            DATE DEFAULT NULL,
    p_platform      TEXT DEFAULT NULL,
    p_restaurant_id VARCHAR(80) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_from       DATE := COALESCE(p_from, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 29);
    v_to         DATE := COALESCE(p_to, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_start_ts   TIMESTAMPTZ := (v_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end_ts     TIMESTAMPTZ := ((v_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_totals     JSONB;
    v_by_day     JSONB;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    SELECT jsonb_build_object(
        'home_view',         COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view'),
        'restaurant_view',   COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view'),
        'add_to_cart',       COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart'),
        'checkout_start',    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start'),
        'order_submit',      COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit'),
        'order_created',     COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created'),
        'payment_confirmed', COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed'),
        'order_accepted',    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted'),
        'order_completed',   COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')
    )
    INTO v_totals
    FROM public.analytics_events
    WHERE occurred_at >= v_start_ts
      AND occurred_at < v_end_ts
      AND (p_platform IS NULL OR p_platform = 'ALL' OR platform = p_platform)
      AND (p_restaurant_id IS NULL OR restaurant_id = p_restaurant_id);

    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day_eat DESC), '[]'::jsonb)
    INTO v_by_day
    FROM (
        SELECT
            (occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
            platform,
            app_version,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER AS home_view,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER AS restaurant_view,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER AS add_to_cart,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER AS checkout_start,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER AS order_submit,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER AS order_created,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER AS payment_confirmed,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER AS order_accepted,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER AS order_completed
        FROM public.analytics_events
        WHERE occurred_at >= v_start_ts
          AND occurred_at < v_end_ts
          AND (p_platform IS NULL OR p_platform = 'ALL' OR platform = p_platform)
          AND (p_restaurant_id IS NULL OR restaurant_id = p_restaurant_id)
        GROUP BY 1, 2, 3
        ORDER BY 1 DESC, 2, 3
        LIMIT 200
    ) t;

    RETURN jsonb_build_object(
        'from', v_from,
        'to', v_to,
        'totals', COALESCE(v_totals, '{}'::jsonb),
        'rows', v_by_day
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_search_gaps_daily_secure(
    p_from DATE DEFAULT NULL,
    p_to   DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_from DATE := COALESCE(p_from, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 29);
    v_to   DATE := COALESCE(p_to, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(row_to_json(t))
        FROM (
            SELECT query, SUM(zero_result_count)::INTEGER AS zero_result_count
            FROM public.search_gaps_daily
            WHERE day_eat >= v_from AND day_eat <= v_to
            GROUP BY query
            ORDER BY 2 DESC, 1
            LIMIT 50
        ) t
    ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_funnel_daily_secure(DATE, DATE, TEXT, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_funnel_daily_secure(DATE, DATE, TEXT, VARCHAR) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_get_search_gaps_daily_secure(DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_search_gaps_daily_secure(DATE, DATE) TO authenticated;

-- 9. Retention Job (180 days raw, preserve daily aggregates) & Cron Definition
CREATE OR REPLACE FUNCTION public.purge_old_analytics_events_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cutoff  TIMESTAMPTZ := NOW() - INTERVAL '180 days';
    v_deleted INTEGER := 0;
BEGIN
    INSERT INTO public.analytics_funnel_daily (
        day_eat, platform, app_version,
        home_view_sessions, restaurant_view_sessions, add_to_cart_sessions,
        checkout_start_sessions, order_submit_sessions, order_created_sessions,
        payment_confirmed_sessions, order_accepted_sessions, order_completed_sessions
    )
    SELECT
        (occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE,
        platform,
        app_version,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER
    FROM public.analytics_events
    WHERE occurred_at < v_cutoff
    GROUP BY 1, 2, 3
    ON CONFLICT (day_eat, platform, app_version) DO UPDATE SET
        home_view_sessions         = GREATEST(analytics_funnel_daily.home_view_sessions, EXCLUDED.home_view_sessions),
        restaurant_view_sessions   = GREATEST(analytics_funnel_daily.restaurant_view_sessions, EXCLUDED.restaurant_view_sessions),
        add_to_cart_sessions       = GREATEST(analytics_funnel_daily.add_to_cart_sessions, EXCLUDED.add_to_cart_sessions),
        checkout_start_sessions    = GREATEST(analytics_funnel_daily.checkout_start_sessions, EXCLUDED.checkout_start_sessions),
        order_submit_sessions      = GREATEST(analytics_funnel_daily.order_submit_sessions, EXCLUDED.order_submit_sessions),
        order_created_sessions     = GREATEST(analytics_funnel_daily.order_created_sessions, EXCLUDED.order_created_sessions),
        payment_confirmed_sessions = GREATEST(analytics_funnel_daily.payment_confirmed_sessions, EXCLUDED.payment_confirmed_sessions),
        order_accepted_sessions    = GREATEST(analytics_funnel_daily.order_accepted_sessions, EXCLUDED.order_accepted_sessions),
        order_completed_sessions   = GREATEST(analytics_funnel_daily.order_completed_sessions, EXCLUDED.order_completed_sessions);

    DELETE FROM public.analytics_events WHERE occurred_at < v_cutoff;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    RETURN jsonb_build_object('deleted_raw_events', v_deleted, 'cutoff', v_cutoff);
END;
$$;

REVOKE ALL ON FUNCTION public.purge_old_analytics_events_job() FROM PUBLIC, anon, authenticated;

-- Latest definition of mlohub_cron_job_definitions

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
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE)
    ,        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

