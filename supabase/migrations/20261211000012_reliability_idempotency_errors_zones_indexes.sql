-- ============================================================================
-- MIGRATION: 20261211000012_reliability_idempotency_errors_zones_indexes.sql
-- Prompt 38: Reliability — Order & Payment Idempotency, Exact Zone Matching,
-- Zero-Vendor Client Error Tracking, Lunch-Peak Indexes & Performance Advisor
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ORDER & PAYMENT IDEMPOTENCY KEYS (Never duplicate orders or payments)
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_user_idempotency_key
    ON public.orders (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_user_idempotency_key
    ON public.payments (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. AUTHORITATIVE LIST OF DELIVERY ZONES & WARDS FOR ADMIN PAUSE PICKER
--    Replaces free-text substring matching with exact selectable zones/wards.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_delivery_zones_list()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_zones TEXT[] := '{}'::TEXT[];
BEGIN
    WITH raw_zones AS (
        SELECT trim(zone_name) AS name
        FROM public.branch_delivery_zones
        WHERE is_active = TRUE AND NULLIF(trim(COALESCE(zone_name, '')), '') IS NOT NULL
        UNION
        SELECT trim(w) AS name
        FROM public.branch_delivery_zones bdz,
             LATERAL unnest(COALESCE(bdz.supported_wards, '{}'::TEXT[])) AS w
        WHERE bdz.is_active = TRUE AND NULLIF(trim(COALESCE(w, '')), '') IS NOT NULL
        UNION
        SELECT trim(ward) AS name
        FROM public.restaurant_branches
        WHERE is_active = TRUE AND NULLIF(trim(COALESCE(ward, '')), '') IS NOT NULL
        UNION
        SELECT trim(district) AS name
        FROM public.restaurant_branches
        WHERE is_active = TRUE AND NULLIF(trim(COALESCE(district, '')), '') IS NOT NULL
    )
    SELECT COALESCE(array_agg(DISTINCT name ORDER BY name ASC), '{}'::TEXT[])
    INTO v_zones
    FROM raw_zones
    WHERE length(name) >= 2;

    -- Include canonical service_areas if table exists
    IF to_regclass('public.service_areas') IS NOT NULL THEN
        EXECUTE $q$
            SELECT COALESCE(array_agg(DISTINCT z ORDER BY z ASC), '{}'::TEXT[])
            FROM (
                SELECT unnest($1) AS z
                UNION
                SELECT trim(name) AS z
                FROM public.service_areas
                WHERE NULLIF(trim(COALESCE(name, '')), '') IS NOT NULL
            ) combined
        $q$
        INTO v_zones
        USING v_zones;
    END IF;

    RETURN v_zones;
END;
$$;

REVOKE ALL ON FUNCTION public.get_delivery_zones_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_delivery_zones_list() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. RECREATE create_order_secure FROM LATEST (20261211000010)
--    ONLY TWO CHANGES:
--      (a) Optional p_idempotency_key VARCHAR(120) DEFAULT NULL:
--          locks (user_id, idempotency_key) and returns existing order on replay.
--      (b) Exact zone matching ONLY: removes LIKE '%name%' substring matching.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID);

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL,
    p_idempotency_key       VARCHAR(120) DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
    v_existing_order RECORD;
    v_clean_idem_key VARCHAR(120) := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_delivery_fee INTEGER := 0;
    v_total INTEGER := 0;
    v_item RECORD;
    v_limit_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_line_subtotal INTEGER;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
    v_zone RECORD;
    v_zone_min_order INTEGER := 0;
    v_quote RECORD;
    v_prep_quote INTEGER;
    v_item_stock_status item_stock_status_enum;
    v_item_op_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daily_limit INTEGER;
    v_sold_today INTEGER;
    v_is_expired_temp BOOLEAN := FALSE;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_maintenance BOOLEAN := FALSE;
    v_orders_paused BOOLEAN := FALSE;
    v_paused_zones TEXT[] := '{}'::TEXT[];
    v_matched_zone TEXT := NULL;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
BEGIN
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    -- Idempotency check (atomic per customer + client key)
    IF v_clean_idem_key IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('order_idem:' || v_user_id::text),
            hashtext(v_clean_idem_key)
        );

        SELECT
            id,
            order_number,
            subtotal_tzs,
            service_fee_tzs,
            delivery_fee_tzs,
            total_tzs,
            dining_option
        INTO v_existing_order
        FROM public.orders
        WHERE user_id = v_user_id
          AND idempotency_key = v_clean_idem_key
        LIMIT 1;

        IF FOUND THEN
            RETURN jsonb_build_object(
                'success', TRUE,
                'idempotent_replay', TRUE,
                'order_id', v_existing_order.id,
                'order_number', v_existing_order.order_number,
                'subtotal_tzs', v_existing_order.subtotal_tzs,
                'service_fee_tzs', v_existing_order.service_fee_tzs,
                'delivery_fee_tzs', v_existing_order.delivery_fee_tzs,
                'total_tzs', v_existing_order.total_tzs,
                'fulfillment_type', v_existing_order.dining_option
            );
        END IF;
    END IF;

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(paused_zones, '{}'::TEXT[])
    INTO
        v_maintenance,
        v_orders_paused,
        v_paused_zones
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    IF v_orders_paused IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: PLATFORM_ORDERS_PAUSED: New orders are temporarily paused across MloHub.';
    END IF;

    SELECT
        delivery_min_order_tzs,
        minimum_order_value_tzs
    INTO
        v_delivery_min_order_tzs,
        v_min_order_subtotal
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    SELECT * INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    -- Enforce paused neighbourhoods / delivery zones on the server (EXACT match only; no LIKE '%name%')
    IF array_length(v_paused_zones, 1) IS NOT NULL THEN
        SELECT pz INTO v_matched_zone
        FROM unnest(v_paused_zones) AS pz
        WHERE length(trim(pz)) > 0
          AND (
              lower(trim(COALESCE(v_branch.ward, ''))) = lower(trim(pz))
              OR lower(trim(COALESCE(v_branch.district, ''))) = lower(trim(pz))
              OR lower(trim(COALESCE(v_branch.region, ''))) = lower(trim(pz))
          )
        LIMIT 1;

        IF v_matched_zone IS NOT NULL THEN
            RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
        END IF;
    END IF;

    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            SELECT * INTO v_quote
            FROM public.delivery_quotes
            WHERE id = p_delivery_quote_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id;
            END IF;

            IF v_quote.user_id != v_user_id THEN
                RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.';
            END IF;

            IF v_quote.branch_id != p_branch_id THEN
                RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.';
            END IF;

            IF v_quote.consumed_at IS NOT NULL THEN
                RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id;
            END IF;

            IF v_quote.expires_at <= v_now THEN
                RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.';
            END IF;

            v_delivery_fee := v_quote.delivery_fee_tzs;
            v_quote_distance := v_quote.distance_meters;
            v_quote_duration := v_quote.duration_seconds;
            v_quote_dest_lat := v_quote.destination_latitude;
            v_quote_dest_lng := v_quote.destination_longitude;
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
            END IF;

            SELECT * INTO v_zone
            FROM public.branch_delivery_zones
            WHERE id = p_delivery_zone_id
              AND branch_id = p_branch_id
              AND is_active = TRUE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.',
                    p_delivery_zone_id, p_branch_id;
            END IF;

            -- Exact zone / ward match ONLY (no LIKE '%name%')
            IF array_length(v_paused_zones, 1) IS NOT NULL THEN
                SELECT pz INTO v_matched_zone
                FROM unnest(v_paused_zones) AS pz
                WHERE length(trim(pz)) > 0
                  AND (
                      lower(trim(COALESCE(v_zone.zone_name, ''))) = lower(trim(pz))
                      OR EXISTS (
                          SELECT 1 FROM unnest(COALESCE(v_zone.supported_wards, '{}'::TEXT[])) AS w
                          WHERE lower(trim(w)) = lower(trim(pz))
                      )
                  )
                LIMIT 1;

                IF v_matched_zone IS NOT NULL THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
                END IF;
            END IF;

            v_delivery_fee := v_zone.fee_tzs;
            v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    -- Acquire deterministic advisory locks and enforce per-dish daily portion limits
    FOR v_limit_item IN
        SELECT
            req.menu_item_id,
            SUM(req.quantity)::INTEGER AS requested_qty
        FROM jsonb_to_recordset(p_items)
            AS req(menu_item_id VARCHAR(80), quantity INTEGER)
        GROUP BY req.menu_item_id
        ORDER BY req.menu_item_id ASC
    LOOP
        IF v_limit_item.requested_qty IS NULL OR v_limit_item.requested_qty <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            mi.item_name,
            bmi.daily_limit
        INTO
            v_item_name,
            v_item_daily_limit
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_items bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_limit_item.menu_item_id
          AND mi.restaurant_id = v_restaurant_id;

        IF FOUND AND v_item_daily_limit IS NOT NULL THEN
            PERFORM pg_advisory_xact_lock(
                hashtext(p_branch_id::text),
                hashtext(v_limit_item.menu_item_id::text)
            );

            SELECT COALESCE(SUM(oi.quantity), 0)::INTEGER
            INTO v_sold_today
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.branch_id = p_branch_id
              AND oi.menu_item_id = v_limit_item.menu_item_id
              AND o.created_at >= v_dar_day_start
              AND o.created_at < v_dar_day_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND (
                  o.payment_status = 'SUCCESS'::public.payment_status_enum
                  OR o.created_at > (v_now - INTERVAL '15 minutes')
              );

            IF (v_sold_today + v_limit_item.requested_qty) > v_item_daily_limit THEN
                RAISE EXCEPTION '409 Conflict: DAILY_LIMIT_REACHED: Menu item "%" has only % portion(s) remaining today.',
                    v_item_name, GREATEST(v_item_daily_limit - v_sold_today, 0);
            END IF;
        END IF;
    END LOOP;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        IF v_item.quantity <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name),
            COALESCE(bmi.is_available, mi.is_available),
            COALESCE(bmi.is_archived, mi.is_archived, false),
            COALESCE(bmi.stock_status, mi.stock_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.operational_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.unavailable_until, mi.unavailable_until),
            mi.daypart_start,
            mi.daypart_end,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until <= v_now
                AND bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
            )
        INTO
            v_base_trusted_price, v_item_name, v_is_available, v_is_archived,
            v_item_stock_status, v_item_op_status, v_item_unavail_until,
            v_item_daypart_start, v_item_daypart_end, v_is_expired_temp
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id
          AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id;
        END IF;

        IF v_is_archived = TRUE THEN
            RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name;
        END IF;

        IF v_is_expired_temp THEN
            SELECT COALESCE(mi.is_available, TRUE), COALESCE(mi.stock_status, 'IN_STOCK'::item_stock_status_enum)
            INTO v_is_available, v_item_stock_status
            FROM public.menu_items mi
            WHERE mi.id = v_item.menu_item_id;
        END IF;

        IF v_item_unavail_until IS NOT NULL
           AND v_item_unavail_until > v_now
           AND (
               v_item_op_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
               OR v_item_stock_status = 'TEMPORARILY_UNAVAILABLE'
           )
        THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_is_available = FALSE THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name;
        END IF;

        IF v_item_stock_status = 'OUT_OF_STOCK' THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name;
        END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.',
                    v_item_name, v_item_daypart_start, v_item_daypart_end;
            END IF;
        END IF;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        v_line_subtotal := v_trusted_unit_price * v_item.quantity;
        v_subtotal      := v_subtotal + v_line_subtotal;
        v_items_count   := v_items_count + 1;
        v_total_units   := v_total_units + v_item.quantity;
    END LOOP;

    IF v_items_count = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Order must contain at least one item.';
    END IF;

    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    INSERT INTO public.orders (
        id,
        order_number,
        user_id,
        restaurant_id,
        branch_id,
        status,
        payment_status,
        subtotal_tzs,
        service_fee_tzs,
        total_tzs,
        delivery_fee_tzs,
        dining_option,
        delivery_address,
        special_instructions,
        delivery_quote_id,
        delivery_distance_meters,
        delivery_duration_seconds,
        delivery_destination_latitude,
        delivery_destination_longitude,
        estimated_prep_minutes,
        idempotency_key,
        created_at,
        updated_at
    )
    VALUES (
        v_order_id,
        v_order_number,
        v_user_id,
        v_restaurant_id,
        p_branch_id,
        'PENDING',
        'PENDING',
        v_subtotal,
        v_service_fee,
        v_total,
        v_delivery_fee,
        p_fulfillment_type,
        p_delivery_address,
        p_special_instructions,
        p_delivery_quote_id,
        v_quote_distance,
        v_quote_duration,
        v_quote_dest_lat,
        v_quote_dest_lng,
        v_prep_quote,
        v_clean_idem_key,
        v_now,
        v_now
    );

    IF p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now,
            consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_mod_snapshot := v_mod_result->'snapshot';
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        INSERT INTO public.order_items (
            id,
            order_id,
            menu_item_id,
            item_name,
            item_name_snapshot,
            unit_price_tzs,
            price_snapshot,
            quantity,
            total_price_tzs,
            special_notes,
            selected_modifiers
        )
        VALUES (
            'item_ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16),
            v_order_id,
            v_item.menu_item_id,
            v_item_name,
            v_item_name,
            v_trusted_unit_price,
            v_trusted_unit_price,
            v_item.quantity,
            v_trusted_unit_price * v_item.quantity,
            v_item.special_notes,
            v_mod_snapshot
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent_replay', FALSE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. CLIENT ERROR TRACKING WITHOUT AN OUTSIDE SERVICE (PII-free, rate-limited)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_error_events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_hash   VARCHAR(64) NOT NULL,
    fingerprint   VARCHAR(64) NOT NULL,
    message       TEXT NOT NULL,
    stack_trimmed TEXT,
    route         VARCHAR(160),
    platform      VARCHAR(24),
    app_env       VARCHAR(24),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_client_error_events_created_fp
    ON public.client_error_events (created_at DESC, fingerprint);

CREATE INDEX IF NOT EXISTS idx_client_error_events_device_created
    ON public.client_error_events (device_hash, created_at DESC);

ALTER TABLE public.client_error_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_error_events FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Admins read client error events" ON public.client_error_events;
CREATE POLICY "Admins read client error events"
    ON public.client_error_events
    FOR SELECT
    TO authenticated
    USING (public.is_admin((SELECT auth.uid())));

GRANT SELECT ON public.client_error_events TO authenticated;
GRANT ALL ON public.client_error_events TO service_role;

CREATE OR REPLACE FUNCTION public.log_client_error_secure(
    p_device_hash TEXT,
    p_message     TEXT,
    p_stack       TEXT DEFAULT NULL,
    p_route       TEXT DEFAULT NULL,
    p_platform    TEXT DEFAULT 'web',
    p_app_env     TEXT DEFAULT 'staging'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_device VARCHAR(64) := left(regexp_replace(trim(COALESCE(p_device_hash, '')), '[^a-zA-Z0-9_-]', '', 'g'), 64);
    v_recent_count INTEGER := 0;
    v_msg TEXT;
    v_stack TEXT;
    v_route VARCHAR(160);
    v_fp VARCHAR(64);
BEGIN
    IF length(v_device) < 6 THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'INVALID_DEVICE_HASH');
    END IF;

    -- Rate limit: max 20 error events per device per 15 minutes
    SELECT COUNT(*)::INTEGER
    INTO v_recent_count
    FROM public.client_error_events
    WHERE device_hash = v_device
      AND created_at >= (v_now - INTERVAL '15 minutes');

    IF v_recent_count >= 20 THEN
        RETURN jsonb_build_object('accepted', FALSE, 'rate_limited', TRUE);
    END IF;

    -- Scrub PII (emails, phones, bearer/JWT tokens) and trim length
    v_msg := left(trim(COALESCE(p_message, 'Unknown error')), 300);
    v_msg := regexp_replace(v_msg, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g');
    v_msg := regexp_replace(v_msg, '\+?[0-9]{9,15}', '[phone]', 'g');
    v_msg := regexp_replace(v_msg, 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[token]', 'g');

    v_stack := NULLIF(left(trim(COALESCE(p_stack, '')), 1000), '');
    IF v_stack IS NOT NULL THEN
        v_stack := regexp_replace(v_stack, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g');
        v_stack := regexp_replace(v_stack, '\+?[0-9]{9,15}', '[phone]', 'g');
        v_stack := regexp_replace(v_stack, 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[token]', 'g');
    END IF;

    v_route := left(regexp_replace(trim(COALESCE(p_route, '/')), '\?.*$', ''), 160);
    v_fp := substr(md5(lower(v_msg) || '|' || COALESCE(v_route, '/')), 1, 32);

    INSERT INTO public.client_error_events (
        device_hash,
        fingerprint,
        message,
        stack_trimmed,
        route,
        platform,
        app_env,
        created_at
    ) VALUES (
        v_device,
        v_fp,
        v_msg,
        v_stack,
        v_route,
        left(COALESCE(p_platform, 'web'), 24),
        left(COALESCE(p_app_env, 'staging'), 24),
        v_now
    );

    RETURN jsonb_build_object('accepted', TRUE, 'fingerprint', v_fp);
END;
$$;

REVOKE ALL ON FUNCTION public.log_client_error_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_client_error_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- Update get_admin_system_health_telemetry() to include top_client_errors_24h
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
    v_last_cron_success TIMESTAMPTZ;
    v_last_hb TIMESTAMPTZ;
    v_last_success TIMESTAMPTZ;
    v_last_error TEXT;
    v_missed_runs INTEGER;
    v_cron_status TEXT;
    v_outbox JSONB;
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

    FOR v_cron_rec IN
        SELECT * FROM (VALUES
            ('auto-cancel-unaccepted-orders',              'Accept Timeout Auto-Cancel',   'Kufuta oda zisizokubaliwa',  1),
            ('process-notification-outbox',                'Notification Outbox Worker',   'Kutuma arifa na SMS',        1),
            ('expire-branch-busy-modes',                   'Busy Mode Auto-Off',           'Kuzima hali ya shughuli',    1),
            ('mlohub-daily-owner-summary',                 'Daily Owner Summary (21:00)',  'Muhtasari wa siku (21:00)',  1440),
            ('mlohub_daily_money_reconciliation_0600_eat', 'Daily Reconciliation (06:00)', 'Uhakiki wa fedha (06:00)',   1440),
            ('mlohub_daily_merchant_settlements_0700_eat', 'Daily Settlements (07:00)',    'Malipo ya migahawa (07:00)', 1440),
            ('mlohub_nightly_restaurant_health',           'Nightly Health Score (03:30)', 'Alama ya afya (03:30)',      1440)
        ) AS t(job_name, label_en, label_sw, interval_minutes)
    LOOP
        v_last_cron_success := NULL;
        v_last_hb := NULL;
        v_last_error := NULL;

        BEGIN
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
            v_last_cron_success := NULL;
        END;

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

        IF v_last_success IS NULL THEN
            v_missed_runs := 2;
            v_cron_status := 'RED';
        ELSE
            v_missed_runs := GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (v_now - v_last_success)) / 60.0 / v_cron_rec.interval_minutes)::INTEGER
            );
            IF v_missed_runs >= 2 THEN
                v_cron_status := 'RED';
            ELSIF v_missed_runs = 1 THEN
                v_cron_status := 'AMBER';
            ELSE
                v_cron_status := 'GREEN';
            END IF;
        END IF;

        IF v_cron_status = 'RED' THEN
            v_has_cron_red := TRUE;
        END IF;

        v_crons := v_crons || jsonb_build_array(
            jsonb_build_object(
                'job_name', v_cron_rec.job_name,
                'label_en', v_cron_rec.label_en,
                'label_sw', v_cron_rec.label_sw,
                'expected_interval_minutes', v_cron_rec.interval_minutes,
                'last_success_at', v_last_success,
                'missed_runs', v_missed_runs,
                'status', v_cron_status,
                'last_error', v_last_error
            )
        );
    END LOOP;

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

-- ----------------------------------------------------------------------------
-- 5. LUNCH-PEAK COMPOSITE INDEXES + PERFORMANCE ADVISOR FIXES
--    Covers hot order/payment/live-ops queries AND indexes all unindexed FKs.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_branch_daily_limit_hot
    ON public.orders (branch_id, created_at DESC)
    WHERE status <> 'CANCELLED'::public.order_status_enum;

CREATE INDEX IF NOT EXISTS idx_orders_live_ops_active
    ON public.orders (status, payment_status, created_at DESC)
    WHERE status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum);

CREATE INDEX IF NOT EXISTS idx_orders_accept_overdue_hot
    ON public.orders (accept_by_at)
    WHERE status = 'PENDING'::public.order_status_enum
      AND payment_status = 'SUCCESS'::public.payment_status_enum
      AND accept_by_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_menu_item_order
    ON public.order_items (menu_item_id, order_id);

CREATE INDEX IF NOT EXISTS idx_payments_order_status_created
    ON public.payments (order_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_recent_30m
    ON public.payments (created_at DESC, status);

CREATE INDEX IF NOT EXISTS idx_refund_requests_open_requested
    ON public.refund_requests (requested_at)
    WHERE completed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_outbox_pending_processing
    ON public.notification_event_outbox (processing_status, created_at DESC)
    WHERE processing_status IN ('PENDING', 'PROCESSING', 'FAILED', 'DEAD_LETTER');

-- Performance Advisor: create covering indexes for EVERY remaining unindexed foreign key in public
DO $$
DECLARE
    v_fk RECORD;
    v_idx_name TEXT;
    v_cols_sql TEXT;
BEGIN
    FOR v_fk IN
        SELECT
            c.conrelid,
            rel.relname AS tbl_name,
            c.conname AS fk_name,
            array_agg(a.attname ORDER BY u.ord) AS col_names
        FROM pg_constraint c
        JOIN pg_class rel ON rel.oid = c.conrelid
        CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
        WHERE c.contype = 'f'
          AND c.connamespace = 'public'::regnamespace
          AND NOT EXISTS (
              SELECT 1 FROM pg_index i
              WHERE i.indrelid = c.conrelid
                AND i.indisvalid
                AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey
          )
        GROUP BY c.conrelid, rel.relname, c.conname
    LOOP
        v_idx_name := left('idx_fk_' || v_fk.tbl_name || '_' || substr(md5(v_fk.fk_name), 1, 8), 63);
        SELECT string_agg(quote_ident(col), ', ') INTO v_cols_sql FROM unnest(v_fk.col_names) AS col;
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', v_idx_name, v_fk.tbl_name, v_cols_sql);
    END LOOP;
END $$;

COMMIT;
