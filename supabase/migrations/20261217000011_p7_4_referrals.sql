-- ============================================================================
-- P7-4: Customer Referrals, Anti-Fraud, Vouchers & 48h Reward Job
-- ============================================================================

-- 1. Referral settings on platform_financial_settings (editable with settings.edit)
ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS referral_friend_tzs INTEGER NOT NULL DEFAULT 2000 CHECK (referral_friend_tzs >= 0),
    ADD COLUMN IF NOT EXISTS referral_referrer_tzs INTEGER NOT NULL DEFAULT 2000 CHECK (referral_referrer_tzs >= 0),
    ADD COLUMN IF NOT EXISTS referral_min_order_tzs INTEGER NOT NULL DEFAULT 8000 CHECK (referral_min_order_tzs >= 0);

-- 2. Non-transferable user assignment on promotions
ALTER TABLE public.promotions
    ADD COLUMN IF NOT EXISTS assigned_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_promotions_assigned_user
    ON public.promotions (assigned_user_id, status)
    WHERE assigned_user_id IS NOT NULL;

CREATE OR REPLACE VIEW public.active_promotions_public AS
SELECT
    id, owner_type, restaurant_id, branch_ids, kind, audience,
    min_subtotal_tzs, discount_percent, discount_fixed_tzs, max_discount_tzs,
    menu_item_id, restaurant_share_pct, platform_share_pct,
    per_customer_limit, daypart_start, daypart_end,
    starts_at, ends_at, status, code, title_en, title_sw
FROM public.promotions
WHERE status = 'ACTIVE'
  AND starts_at <= clock_timestamp()
  AND ends_at > clock_timestamp()
  AND (assigned_user_id IS NULL OR assigned_user_id = auth.uid());

GRANT SELECT ON public.active_promotions_public TO anon, authenticated;

DROP POLICY IF EXISTS promotions_assigned_user_select ON public.promotions;
CREATE POLICY promotions_assigned_user_select
    ON public.promotions
    FOR SELECT
    TO authenticated
    USING (assigned_user_id = auth.uid());

-- 3. Referral codes & referrals tables
CREATE TABLE IF NOT EXISTS public.referral_codes (
    user_id     UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    code        VARCHAR(8) NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT referral_codes_format_chk CHECK (
        length(code) BETWEEN 6 AND 8
        AND code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6,8}$'
    )
);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS referral_codes_self_select ON public.referral_codes;
CREATE POLICY referral_codes_self_select
    ON public.referral_codes
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS referral_codes_admin_select ON public.referral_codes;
CREATE POLICY referral_codes_admin_select
    ON public.referral_codes
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('support.view'));

CREATE TABLE IF NOT EXISTS public.referrals (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    referred_user_id    UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    referral_code       VARCHAR(8) NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED')),
    reject_reason       TEXT NULL,
    qualifying_order_id VARCHAR(80) NULL REFERENCES public.orders(id) ON DELETE SET NULL,
    friend_voucher_id   UUID NULL REFERENCES public.promotions(id) ON DELETE SET NULL,
    referrer_voucher_id UUID NULL REFERENCES public.promotions(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    qualified_at        TIMESTAMPTZ NULL,
    rewarded_at         TIMESTAMPTZ NULL,
    rejected_at         TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer_status
    ON public.referrals (referrer_user_id, status, rewarded_at);

CREATE INDEX IF NOT EXISTS idx_referrals_status_created
    ON public.referrals (status, created_at);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS referrals_self_select ON public.referrals;
CREATE POLICY referrals_self_select
    ON public.referrals
    FOR SELECT
    TO authenticated
    USING (referrer_user_id = auth.uid() OR referred_user_id = auth.uid());

DROP POLICY IF EXISTS referrals_admin_select ON public.referrals;
CREATE POLICY referrals_admin_select
    ON public.referrals
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('support.view'));

-- 4. Recreate _price_order_internal (from 20261217000006) adding assigned_user_id check
CREATE OR REPLACE FUNCTION public._price_order_internal(
    p_user_id           UUID,
    p_branch_id         UUID,
    p_items             JSONB,
    p_fulfillment_type  VARCHAR(30) DEFAULT 'Delivery',
    p_delivery_quote_id UUID DEFAULT NULL,
    p_delivery_zone_id  UUID DEFAULT NULL,
    p_payment_method    public.payment_method_enum DEFAULT NULL,
    p_promotion_code    VARCHAR(40) DEFAULT NULL,
    p_for_checkout      BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_branch RECORD;
    v_restaurant_id VARCHAR(80);
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_maintenance BOOLEAN := FALSE;
    v_orders_paused BOOLEAN := FALSE;
    v_cash_service_fee_enabled BOOLEAN := TRUE;
    v_promotions_enabled BOOLEAN := TRUE;
    v_accept_timeout_minutes INTEGER := 10;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_promo_daily_cap BIGINT := 0;
    v_vat_registered BOOLEAN := FALSE;
    v_vat_rate_bps INTEGER := 1800;
    v_vat_inclusive BOOLEAN := TRUE;
    v_vat_effective_from TIMESTAMPTZ := NULL;
    v_vat_tzs BIGINT := 0;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
    v_quote RECORD;
    v_zone RECORD;
    v_pz RECORD;
    v_matched_zone TEXT := NULL;
    v_delivery_fee INTEGER := 0;
    v_zone_min_order INTEGER := 0;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
    v_item RECORD;
    v_limit_item RECORD;
    v_item_name TEXT;
    v_item_daily_limit INTEGER;
    v_sold_today INTEGER;
    v_base_trusted_price INTEGER;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_item_stock_status item_stock_status_enum;
    v_item_op_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_is_expired_temp BOOLEAN := FALSE;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_trusted_unit_price INTEGER;
    v_line_subtotal INTEGER;
    v_subtotal INTEGER := 0;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_clean_code VARCHAR(40) := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
    v_user_verified BOOLEAN := FALSE;
    v_user_phone TEXT := NULL;
    v_user_last_phone TEXT := NULL;
    v_today_plat_spent BIGINT := 0;
    v_cand RECORD;
    v_cand_disc INTEGER;
    v_cand_rest_share INTEGER;
    v_cand_plat_share INTEGER;
    v_cand_err_code TEXT;
    v_cand_err_msg TEXT;
    v_cand_missing INTEGER;
    v_eligible_amt INTEGER;
    v_used_cnt INTEGER;
    v_prior_any INTEGER;
    v_prior_rest INTEGER;
    v_prior_60d INTEGER;
    v_in_daypart BOOLEAN;
    v_best_promo_id UUID := NULL;
    v_best_code VARCHAR(40) := NULL;
    v_best_kind VARCHAR(40) := NULL;
    v_best_title_en TEXT := NULL;
    v_best_title_sw TEXT := NULL;
    v_best_disc INTEGER := 0;
    v_best_rest_share INTEGER := 0;
    v_best_plat_share INTEGER := 0;
    v_best_budget BIGINT := NULL;
    v_promo_warning JSONB := NULL;
    v_locked_promo RECORD;
    v_prep_quote INTEGER := NULL;
    v_total INTEGER := 0;
BEGIN
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(p_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(cash_service_fee_enabled, TRUE),
        COALESCE(accept_timeout_minutes, 10),
        COALESCE(promotions_enabled, TRUE)
    INTO
        v_maintenance,
        v_orders_paused,
        v_cash_service_fee_enabled,
        v_accept_timeout_minutes,
        v_promotions_enabled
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
        minimum_order_value_tzs,
        COALESCE(promotion_daily_cap_tzs, 0),
        COALESCE(vat_registered, FALSE),
        COALESCE(vat_rate_bps, 1800),
        COALESCE(vat_prices_inclusive, TRUE),
        vat_effective_from
    INTO
        v_delivery_min_order_tzs,
        v_min_order_subtotal,
        v_promo_daily_cap,
        v_vat_registered,
        v_vat_rate_bps,
        v_vat_inclusive,
        v_vat_effective_from
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    IF p_for_checkout THEN
        SELECT * INTO v_branch
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND is_active = TRUE
        FOR SHARE;
    ELSE
        SELECT * INTO v_branch
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND is_active = TRUE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    SELECT * INTO v_pz
    FROM public._paused_zone_for_point(v_branch.latitude::DOUBLE PRECISION, v_branch.longitude::DOUBLE PRECISION, 'RESTAURANTS_IN_AREA')
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_pz.area_name;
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
                IF p_for_checkout THEN
                    RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
                END IF;
                v_delivery_fee := 0;
            ELSE
                IF p_for_checkout THEN
                    SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id FOR UPDATE;
                ELSE
                    SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id;
                END IF;
                IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id; END IF;
                IF v_quote.user_id != p_user_id THEN RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.'; END IF;
                IF v_quote.branch_id != p_branch_id THEN RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.'; END IF;
                IF v_quote.consumed_at IS NOT NULL THEN RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id; END IF;
                IF v_quote.expires_at <= v_now THEN RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.'; END IF;

                v_delivery_fee := v_quote.delivery_fee_tzs;
                v_quote_distance := v_quote.distance_meters;
                v_quote_duration := v_quote.duration_seconds;
                v_quote_dest_lat := v_quote.destination_latitude;
                v_quote_dest_lng := v_quote.destination_longitude;

                SELECT * INTO v_pz FROM public._paused_zone_for_point(v_quote_dest_lat, v_quote_dest_lng, 'DELIVERY_INTO_AREA') LIMIT 1;
                IF FOUND THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_pz.area_name;
                END IF;
            END IF;
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                IF p_for_checkout THEN
                    RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
                END IF;
                v_delivery_fee := 0;
            ELSE
                SELECT * INTO v_zone
                FROM public.branch_delivery_zones
                WHERE id = p_delivery_zone_id AND branch_id = p_branch_id AND is_active = TRUE;

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.', p_delivery_zone_id, p_branch_id;
                END IF;

                SELECT pz.area_name INTO v_matched_zone
                FROM public.paused_zones pz
                WHERE pz.is_active = TRUE
                  AND (pz.paused_until IS NULL OR pz.paused_until > v_now)
                  AND pz.scope IN ('DELIVERY_INTO_AREA', 'BOTH')
                  AND (
                      lower(trim(COALESCE(v_zone.zone_name, ''))) = lower(trim(pz.area_name))
                      OR EXISTS (
                          SELECT 1 FROM unnest(COALESCE(v_zone.supported_wards, '{}'::TEXT[])) AS w
                          WHERE lower(trim(w)) = lower(trim(pz.area_name))
                      )
                  )
                LIMIT 1;
                IF v_matched_zone IS NOT NULL THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
                END IF;

                v_delivery_fee := v_zone.fee_tzs;
                v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
            END IF;
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
    END IF;

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    IF p_for_checkout THEN
        FOR v_limit_item IN
            SELECT req.menu_item_id, SUM(req.quantity)::INTEGER AS requested_qty
            FROM jsonb_to_recordset(p_items) AS req(menu_item_id VARCHAR(80), quantity INTEGER)
            GROUP BY req.menu_item_id
            ORDER BY req.menu_item_id ASC
        LOOP
            IF v_limit_item.requested_qty IS NULL OR v_limit_item.requested_qty <= 0 THEN
                RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
            END IF;

            SELECT mi.item_name, bmi.daily_limit
            INTO v_item_name, v_item_daily_limit
            FROM public.menu_items mi
            LEFT JOIN public.branch_menu_items bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
            WHERE mi.id = v_limit_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

            IF FOUND AND v_item_daily_limit IS NOT NULL THEN
                PERFORM pg_advisory_xact_lock(hashtext(p_branch_id::text), hashtext(v_limit_item.menu_item_id::text));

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
                      o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
                      OR o.created_at > (v_now - INTERVAL '15 minutes')
                  );

                IF (v_sold_today + v_limit_item.requested_qty) > v_item_daily_limit THEN
                    RAISE EXCEPTION '409 Conflict: DAILY_LIMIT_REACHED: Menu item "%" has only % portion(s) remaining today.',
                        v_item_name, GREATEST(v_item_daily_limit - v_sold_today, 0);
                END IF;
            END IF;
        END LOOP;
    END IF;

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
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id; END IF;
        IF v_is_archived = TRUE THEN RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name; END IF;

        IF v_is_expired_temp THEN
            SELECT COALESCE(mi.is_available, TRUE), COALESCE(mi.stock_status, 'IN_STOCK'::item_stock_status_enum)
            INTO v_is_available, v_item_stock_status
            FROM public.menu_items mi WHERE mi.id = v_item.menu_item_id;
        END IF;

        IF v_item_unavail_until IS NOT NULL AND v_item_unavail_until > v_now
           AND (v_item_op_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
                OR v_item_stock_status = 'TEMPORARILY_UNAVAILABLE') THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_is_available = FALSE THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name; END IF;
        IF v_item_stock_status = 'OUT_OF_STOCK' THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name; END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.', v_item_name, v_item_daypart_start, v_item_daypart_end;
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

    -- Service fee ALWAYS computed on subtotal BEFORE discount
    IF v_is_cash AND NOT v_cash_service_fee_enabled THEN
        v_service_fee := 0;
    ELSE
        v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);
    END IF;

    IF v_vat_registered AND v_vat_effective_from IS NOT NULL AND v_now >= v_vat_effective_from AND v_service_fee > 0 THEN
        v_vat_tzs := public._compute_vat_tzs(v_service_fee, v_vat_rate_bps, v_vat_inclusive);
    END IF;

    -- Promotion evaluation (single best offer, no stacking; code first if supplied)
    IF NOT v_promotions_enabled THEN
        IF v_clean_code IS NOT NULL THEN
            v_promo_warning := jsonb_build_object(
                'code', '409 PROMO_EXHAUSTED',
                'message', 'Promotions are currently disabled.'
            );
        END IF;
    ELSE
        SELECT
            COALESCE(is_phone_verified, FALSE),
            NULLIF(trim(COALESCE(phone, '')), ''),
            NULLIF(trim(COALESCE(last_payment_phone, '')), '')
        INTO v_user_verified, v_user_phone, v_user_last_phone
        FROM public.profiles
        WHERE id = p_user_id;

        SELECT COALESCE(SUM(pr.platform_funded_tzs), 0)::BIGINT
        INTO v_today_plat_spent
        FROM public.promotion_redemptions pr
        WHERE pr.status = 'APPLIED'
          AND pr.created_at >= v_dar_day_start
          AND pr.created_at < v_dar_day_end;

        SELECT
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum),
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND restaurant_id = v_restaurant_id),
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND created_at >= v_now - INTERVAL '60 days')
        INTO v_prior_any, v_prior_rest, v_prior_60d
        FROM public.orders
        WHERE user_id = p_user_id;

        IF v_clean_code IS NOT NULL THEN
            SELECT * INTO v_cand
            FROM public.promotions p
            WHERE upper(trim(p.code)) = v_clean_code
            LIMIT 1;

            IF NOT FOUND THEN
                v_promo_warning := jsonb_build_object(
                    'code', '400 PROMO_CODE_INVALID',
                    'message', 'Promotion code is not valid.'
                );
            END IF;
        END IF;

        IF v_promo_warning IS NULL THEN
            FOR v_cand IN
                SELECT p.*
                FROM public.promotions p
                WHERE p.status = 'ACTIVE'
                  AND p.starts_at <= v_now
                  AND p.ends_at > v_now
                  AND (p.restaurant_id IS NULL OR p.restaurant_id = v_restaurant_id)
                  AND (p.branch_ids IS NULL OR p_branch_id = ANY(p.branch_ids))
                  AND (
                      (v_clean_code IS NOT NULL AND upper(trim(p.code)) = v_clean_code)
                      OR (v_clean_code IS NULL AND p.code IS NULL)
                  )
                ORDER BY p.created_at ASC
            LOOP
                v_cand_err_code := NULL;
                v_cand_err_msg  := NULL;
                v_cand_missing  := NULL;
                v_cand_disc     := 0;

                -- Assigned-user voucher check (non-transferable)
                IF v_cand.assigned_user_id IS NOT NULL AND v_cand.assigned_user_id <> p_user_id THEN
                    v_cand_err_code := '403 PROMO_CODE_INVALID';
                    v_cand_err_msg  := 'This voucher is assigned to another account.';
                END IF;

                -- Daypart check
                IF v_cand.daypart_start IS NOT NULL AND v_cand.daypart_end IS NOT NULL THEN
                    IF v_cand.daypart_start <= v_cand.daypart_end THEN
                        v_in_daypart := (v_local_clock >= v_cand.daypart_start AND v_local_clock <= v_cand.daypart_end);
                    ELSE
                        v_in_daypart := (v_local_clock >= v_cand.daypart_start OR v_local_clock <= v_cand.daypart_end);
                    END IF;
                    IF NOT v_in_daypart THEN
                        v_cand_err_code := '400 PROMO_CODE_INVALID';
                        v_cand_err_msg  := 'Promotion is outside its active hours.';
                    END IF;
                END IF;

                -- Phone verification check for NEW_TO_PLATFORM / PLATFORM_VOUCHER
                IF v_cand_err_code IS NULL AND (v_cand.audience = 'NEW_TO_PLATFORM' OR v_cand.kind = 'PLATFORM_VOUCHER') THEN
                    IF NOT v_user_verified THEN
                        v_cand_err_code := '403 PROMO_PHONE_VERIFICATION_REQUIRED';
                        v_cand_err_msg  := 'Verify your phone number to use this promotion.';
                    END IF;
                END IF;

                -- Audience eligibility
                IF v_cand_err_code IS NULL THEN
                    IF v_cand.audience = 'NEW_TO_PLATFORM' AND v_prior_any > 0 THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'This promotion is only for your first MloHub order.';
                    ELSIF (v_cand.audience = 'NEW_TO_RESTAURANT' OR v_cand.kind = 'FIRST_ORDER_AT_RESTAURANT') AND v_prior_rest > 0 THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'This promotion is only for your first order at this restaurant.';
                    ELSIF v_cand.audience = 'LAPSED_60D' AND (v_prior_any = 0 OR v_prior_60d > 0) THEN
                        v_cand_err_code := '400 PROMO_CODE_INVALID';
                        v_cand_err_msg  := 'This promotion is for returning customers after 60 days.';
                    END IF;
                END IF;

                -- Minimum subtotal check
                IF v_cand_err_code IS NULL AND v_subtotal < v_cand.min_subtotal_tzs THEN
                    v_cand_err_code := '400 PROMO_MIN_SUBTOTAL_NOT_MET';
                    v_cand_missing  := v_cand.min_subtotal_tzs - v_subtotal;
                    v_cand_err_msg  := 'Add TZS ' || v_cand_missing::TEXT || ' more to qualify.';
                END IF;

                -- Per-customer limit (by user_id AND by phone/last_payment_phone)
                IF v_cand_err_code IS NULL THEN
                    SELECT COUNT(*)::INTEGER INTO v_used_cnt
                    FROM public.promotion_redemptions pr
                    LEFT JOIN public.profiles up ON up.id = pr.user_id
                    WHERE pr.promotion_id = v_cand.id
                      AND pr.status = 'APPLIED'
                      AND (
                          pr.user_id = p_user_id
                          OR (
                              v_user_phone IS NOT NULL
                              AND (pr.payer_phone = v_user_phone OR up.phone = v_user_phone OR up.last_payment_phone = v_user_phone)
                          )
                          OR (
                              v_user_last_phone IS NOT NULL
                              AND (pr.payer_phone = v_user_last_phone OR up.phone = v_user_last_phone OR up.last_payment_phone = v_user_last_phone)
                          )
                      );

                    IF v_used_cnt >= v_cand.per_customer_limit THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'You have already used this promotion.';
                    END IF;
                END IF;

                -- Discount amount calculation (integer TZS, rounded down)
                IF v_cand_err_code IS NULL THEN
                    IF v_cand.kind = 'FREE_DELIVERY' THEN
                        IF v_cand.discount_percent IS NOT NULL THEN
                            v_cand_disc := (v_delivery_fee * v_cand.discount_percent) / 100;
                        ELSIF v_cand.discount_fixed_tzs IS NOT NULL THEN
                            v_cand_disc := v_cand.discount_fixed_tzs;
                        ELSE
                            v_cand_disc := v_delivery_fee;
                        END IF;
                        IF v_cand.max_discount_tzs IS NOT NULL THEN
                            v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                        END IF;
                        v_cand_disc := LEAST(v_cand_disc, v_delivery_fee);
                    ELSIF v_cand.kind = 'DISH_DEAL' THEN
                        v_eligible_amt := 0;
                        FOR v_item IN
                            SELECT * FROM jsonb_to_recordset(p_items)
                                AS (menu_item_id VARCHAR(80), quantity INTEGER, selected_modifiers JSONB)
                        LOOP
                            IF v_item.menu_item_id = v_cand.menu_item_id THEN
                                SELECT COALESCE(bmi.price_tzs, mi.price_tzs)
                                INTO v_base_trusted_price
                                FROM public.menu_items mi
                                LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
                                WHERE mi.id = v_item.menu_item_id;
                                v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
                                v_eligible_amt := v_eligible_amt + ((v_base_trusted_price + (v_mod_result->>'price_delta_tzs')::integer) * v_item.quantity);
                            END IF;
                        END LOOP;
                        IF v_eligible_amt <= 0 THEN
                            v_cand_err_code := '400 PROMO_CODE_INVALID';
                            v_cand_err_msg  := 'Qualifying dish is not in your cart.';
                        ELSE
                            IF v_cand.discount_percent IS NOT NULL THEN
                                v_cand_disc := (v_eligible_amt * v_cand.discount_percent) / 100;
                            ELSE
                                v_cand_disc := v_cand.discount_fixed_tzs;
                            END IF;
                            IF v_cand.max_discount_tzs IS NOT NULL THEN
                                v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                            END IF;
                            v_cand_disc := LEAST(v_cand_disc, v_eligible_amt, v_subtotal);
                        END IF;
                    ELSE
                        IF v_cand.discount_percent IS NOT NULL THEN
                            v_cand_disc := (v_subtotal * v_cand.discount_percent) / 100;
                        ELSE
                            v_cand_disc := v_cand.discount_fixed_tzs;
                        END IF;
                        IF v_cand.max_discount_tzs IS NOT NULL THEN
                            v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                        END IF;
                        v_cand_disc := LEAST(v_cand_disc, v_subtotal);
                    END IF;
                END IF;

                -- Funding split & daily platform cap & budget check
                IF v_cand_err_code IS NULL AND v_cand_disc > 0 THEN
                    v_cand_rest_share := (v_cand_disc * v_cand.restaurant_share_pct) / 100;
                    v_cand_plat_share := v_cand_disc - v_cand_rest_share;

                    IF v_cand_plat_share > 0 AND (v_today_plat_spent + v_cand_plat_share) > v_promo_daily_cap THEN
                        v_cand_err_code := '409 PROMO_EXHAUSTED';
                        v_cand_err_msg  := 'Daily platform promotion cap reached.';
                    ELSIF v_cand.budget_tzs IS NOT NULL AND (v_cand.spent_tzs + v_cand_disc) > v_cand.budget_tzs THEN
                        v_cand_err_code := '409 PROMO_EXHAUSTED';
                        v_cand_err_msg  := 'Promotion budget has been exhausted.';
                    END IF;
                END IF;

                IF v_cand_err_code IS NOT NULL THEN
                    IF v_clean_code IS NOT NULL THEN
                        v_promo_warning := jsonb_build_object(
                            'code', v_cand_err_code,
                            'message', v_cand_err_msg,
                            'amount_missing_tzs', v_cand_missing
                        );
                    END IF;
                ELSIF v_cand_disc > v_best_disc THEN
                    v_best_promo_id   := v_cand.id;
                    v_best_code       := v_cand.code;
                    v_best_kind       := v_cand.kind;
                    v_best_title_en   := v_cand.title_en;
                    v_best_title_sw   := v_cand.title_sw;
                    v_best_disc       := v_cand_disc;
                    v_best_rest_share := v_cand_rest_share;
                    v_best_plat_share := v_cand_plat_share;
                    v_best_budget     := v_cand.budget_tzs;
                END IF;
            END LOOP;

            IF v_clean_code IS NOT NULL AND v_best_promo_id IS NULL AND v_promo_warning IS NULL THEN
                v_promo_warning := jsonb_build_object(
                    'code', '400 PROMO_CODE_INVALID',
                    'message', 'Promotion code is inactive, expired, or not valid for this branch.'
                );
            END IF;

            -- Checkout concurrency guard: lock promotion row FOR UPDATE & re-verify budget
            IF p_for_checkout AND v_best_promo_id IS NOT NULL THEN
                SELECT * INTO v_locked_promo
                FROM public.promotions
                WHERE id = v_best_promo_id
                FOR UPDATE;

                IF NOT FOUND OR v_locked_promo.status <> 'ACTIVE'
                   OR (v_locked_promo.budget_tzs IS NOT NULL AND (v_locked_promo.spent_tzs + v_best_disc) > v_locked_promo.budget_tzs) THEN
                    IF FOUND AND v_locked_promo.budget_tzs IS NOT NULL
                       AND (v_locked_promo.spent_tzs + v_best_disc) > v_locked_promo.budget_tzs THEN
                        UPDATE public.promotions
                        SET status = 'ENDED', updated_at = v_now
                        WHERE id = v_best_promo_id;
                    END IF;
                    v_best_promo_id   := NULL;
                    v_best_code       := NULL;
                    v_best_kind       := NULL;
                    v_best_title_en   := NULL;
                    v_best_title_sw   := NULL;
                    v_best_disc       := 0;
                    v_best_rest_share := 0;
                    v_best_plat_share := 0;
                    v_promo_warning := jsonb_build_object(
                        'code', '409 PROMO_EXHAUSTED',
                        'message', 'Promotion budget has been exhausted.'
                    );
                END IF;
            END IF;
        END IF;
    END IF;

    v_total := GREATEST(0, v_subtotal + v_service_fee + v_delivery_fee - v_best_disc);

    RETURN jsonb_build_object(
        'restaurant_id', v_restaurant_id,
        'branch_id', p_branch_id,
        'fulfillment_type', p_fulfillment_type,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'discount_tzs', v_best_disc,
        'restaurant_funded_discount_tzs', v_best_rest_share,
        'platform_funded_discount_tzs', v_best_plat_share,
        'vat_tzs', v_vat_tzs,
        'total_tzs', v_total,
        'promotion_id', v_best_promo_id,
        'promotion_code', v_best_code,
        'promotion_kind', v_best_kind,
        'promotion_title_en', v_best_title_en,
        'promotion_title_sw', v_best_title_sw,
        'promotion_warning', v_promo_warning,
        'quote_distance_meters', v_quote_distance,
        'quote_duration_seconds', v_quote_duration,
        'quote_dest_lat', v_quote_dest_lat,
        'quote_dest_lng', v_quote_dest_lng,
        'accept_timeout_minutes', v_accept_timeout_minutes
    );
END;
$$;

REVOKE ALL ON FUNCTION public._price_order_internal(UUID, UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._price_order_internal(UUID, UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR, BOOLEAN) TO service_role;

-- 5. Internal single-use personal voucher issuer
CREATE OR REPLACE FUNCTION public._issue_referral_voucher_internal(
    p_user_id       UUID,
    p_amount_tzs    INTEGER,
    p_min_order_tzs INTEGER,
    p_audience      VARCHAR(30),
    p_title_en      TEXT,
    p_title_sw      TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_promo_id UUID;
    v_code     VARCHAR(40);
    v_now      TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 THEN
        RETURN NULL;
    END IF;

    v_code := 'REF-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8));

    INSERT INTO public.promotions (
        owner_type, restaurant_id, branch_ids, kind, audience,
        min_subtotal_tzs, discount_percent, discount_fixed_tzs, max_discount_tzs,
        menu_item_id, restaurant_share_pct, platform_share_pct,
        budget_tzs, per_customer_limit, daypart_start, daypart_end,
        starts_at, ends_at, status, code, title_en, title_sw,
        assigned_user_id, created_by
    ) VALUES (
        'PLATFORM', NULL, NULL, 'PLATFORM_VOUCHER', p_audience,
        GREATEST(0, COALESCE(p_min_order_tzs, 0)), NULL, p_amount_tzs, NULL,
        NULL, 0, 100,
        p_amount_tzs, 1, NULL, NULL,
        v_now, v_now + INTERVAL '30 days', 'ACTIVE', v_code, p_title_en, p_title_sw,
        p_user_id, NULL
    )
    RETURNING id INTO v_promo_id;

    RETURN v_promo_id;
END;
$$;

REVOKE ALL ON FUNCTION public._issue_referral_voucher_internal(UUID, INTEGER, INTEGER, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._issue_referral_voucher_internal(UUID, INTEGER, INTEGER, VARCHAR, TEXT, TEXT) TO service_role;

-- 6. Customer: get or create referral code (8 chars, no 0/O/1/I)
CREATE OR REPLACE FUNCTION public.get_or_create_my_referral_code_secure()
RETURNS VARCHAR(8)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid      UUID := auth.uid();
    v_existing VARCHAR(8);
    v_alphabet TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_cand     VARCHAR(8);
    v_i        INTEGER;
    v_try      INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 UNAUTHENTICATED: Sign in required.';
    END IF;

    SELECT code INTO v_existing
    FROM public.referral_codes
    WHERE user_id = v_uid;

    IF FOUND THEN
        RETURN v_existing;
    END IF;

    FOR v_try IN 1..15 LOOP
        v_cand := '';
        FOR v_i IN 1..8 LOOP
            v_cand := v_cand || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::INTEGER, 1);
        END LOOP;

        BEGIN
            INSERT INTO public.referral_codes (user_id, code)
            VALUES (v_uid, v_cand)
            ON CONFLICT (user_id) DO NOTHING;

            SELECT code INTO v_existing
            FROM public.referral_codes
            WHERE user_id = v_uid;

            IF FOUND THEN
                RETURN v_existing;
            END IF;
        EXCEPTION WHEN unique_violation THEN
            -- Retry code generation on collision
        END;
    END LOOP;

    RAISE EXCEPTION '500 REFERRAL_CODE_GENERATION_FAILED: Could not generate unique referral code.';
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_my_referral_code_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_my_referral_code_secure() TO authenticated;

-- 7. Customer: referral summary (code, invited friends, active vouchers, settings)
CREATE OR REPLACE FUNCTION public.get_my_referral_summary_secure()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid        UUID := auth.uid();
    v_code       VARCHAR(8);
    v_friend_amt INTEGER;
    v_ref_amt    INTEGER;
    v_min_amt    INTEGER;
    v_created_at TIMESTAMPTZ;
    v_has_ref    BOOLEAN;
    v_has_ord    BOOLEAN;
    v_referrals  JSONB;
    v_vouchers   JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 UNAUTHENTICATED: Sign in required.';
    END IF;

    v_code := public.get_or_create_my_referral_code_secure();

    SELECT referral_friend_tzs, referral_referrer_tzs, referral_min_order_tzs
    INTO v_friend_amt, v_ref_amt, v_min_amt
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    SELECT created_at INTO v_created_at
    FROM public.profiles
    WHERE id = v_uid;

    SELECT EXISTS (SELECT 1 FROM public.referrals WHERE referred_user_id = v_uid) INTO v_has_ref;
    SELECT EXISTS (SELECT 1 FROM public.orders WHERE user_id = v_uid AND status = 'COMPLETED') INTO v_has_ord;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'status', r.status,
            'created_at', r.created_at,
            'rewarded_at', r.rewarded_at
        ) ORDER BY r.created_at DESC
    ), '[]'::JSONB)
    INTO v_referrals
    FROM public.referrals r
    WHERE r.referrer_user_id = v_uid;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'code', p.code,
            'discount_fixed_tzs', p.discount_fixed_tzs,
            'min_subtotal_tzs', p.min_subtotal_tzs,
            'ends_at', p.ends_at,
            'title_en', p.title_en,
            'title_sw', p.title_sw
        ) ORDER BY p.created_at DESC
    ), '[]'::JSONB)
    INTO v_vouchers
    FROM public.promotions p
    WHERE p.assigned_user_id = v_uid
      AND p.status = 'ACTIVE'
      AND p.ends_at > clock_timestamp()
      AND NOT EXISTS (
          SELECT 1 FROM public.promotion_redemptions pr
          WHERE pr.promotion_id = p.id AND pr.status = 'APPLIED'
      );

    RETURN jsonb_build_object(
        'code', v_code,
        'can_apply_code', (NOT v_has_ref AND NOT v_has_ord AND v_created_at >= clock_timestamp() - INTERVAL '7 days'),
        'settings', jsonb_build_object(
            'friend_tzs', COALESCE(v_friend_amt, 2000),
            'referrer_tzs', COALESCE(v_ref_amt, 2000),
            'min_order_tzs', COALESCE(v_min_amt, 8000)
        ),
        'referrals', v_referrals,
        'vouchers', v_vouchers
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_referral_summary_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_referral_summary_secure() TO authenticated;

-- 8. Customer: apply referral code (within 7 days, anti-fraud, silent generic message on reject)
CREATE OR REPLACE FUNCTION public.apply_referral_code_secure(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid          UUID := auth.uid();
    v_clean_code   TEXT := upper(trim(COALESCE(p_code, '')));
    v_referrer_id  UUID;
    v_friend       RECORD;
    v_referrer     RECORD;
    v_friend_tzs   INTEGER;
    v_min_order    INTEGER;
    v_reject       TEXT := NULL;
    v_now          TIMESTAMPTZ := clock_timestamp();
    v_eat_month_s  TIMESTAMPTZ;
    v_eat_month_e  TIMESTAMPTZ;
    v_month_cnt    INTEGER := 0;
    v_voucher_id   UUID;
    v_voucher_code VARCHAR(40);
    v_referral_id  UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 UNAUTHENTICATED: Sign in required.';
    END IF;

    IF v_clean_code = '' THEN
        RETURN jsonb_build_object('ok', FALSE, 'message', 'This invite can''t be used');
    END IF;

    SELECT user_id INTO v_referrer_id
    FROM public.referral_codes
    WHERE code = v_clean_code;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'message', 'This invite can''t be used');
    END IF;

    IF EXISTS (SELECT 1 FROM public.referrals WHERE referred_user_id = v_uid) THEN
        RETURN jsonb_build_object('ok', FALSE, 'message', 'This invite can''t be used');
    END IF;

    SELECT
        id,
        created_at,
        COALESCE(is_phone_verified, FALSE) AS is_phone_verified,
        NULLIF(trim(COALESCE(phone, '')), '') AS phone,
        NULLIF(trim(COALESCE(last_payment_phone, '')), '') AS last_payment_phone
    INTO v_friend
    FROM public.profiles
    WHERE id = v_uid;

    SELECT
        id,
        NULLIF(trim(COALESCE(phone, '')), '') AS phone,
        NULLIF(trim(COALESCE(last_payment_phone, '')), '') AS last_payment_phone
    INTO v_referrer
    FROM public.profiles
    WHERE id = v_referrer_id;

    -- 7-day sign-up window check
    IF v_friend.created_at < v_now - INTERVAL '7 days' THEN
        v_reject := 'SIGNUP_WINDOW_EXPIRED';
    ELSIF v_referrer_id = v_uid THEN
        v_reject := 'SELF_REFERRAL';
    ELSIF NOT v_friend.is_phone_verified THEN
        v_reject := 'PHONE_NOT_VERIFIED';
    ELSIF EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.user_id = v_uid AND o.status = 'COMPLETED'
    ) THEN
        v_reject := 'PRIOR_COMPLETED_ORDER';
    ELSIF (
        (v_friend.phone IS NOT NULL AND v_friend.phone IN (v_referrer.phone, v_referrer.last_payment_phone))
        OR (v_friend.last_payment_phone IS NOT NULL AND v_friend.last_payment_phone IN (v_referrer.phone, v_referrer.last_payment_phone))
    ) THEN
        v_reject := CASE
            WHEN v_friend.last_payment_phone IS NOT NULL AND v_friend.last_payment_phone IN (v_referrer.phone, v_referrer.last_payment_phone)
                THEN 'MATCHING_PAYMENT_PHONE'
            ELSE 'MATCHING_PHONE'
        END;
    ELSIF EXISTS (
        SELECT 1
        FROM public.push_devices d1
        JOIN public.push_devices d2 ON d1.device_fingerprint = d2.device_fingerprint
        WHERE d1.user_id = v_uid
          AND d2.user_id = v_referrer_id
          AND NULLIF(trim(d1.device_fingerprint), '') IS NOT NULL
    ) THEN
        v_reject := 'MATCHING_DEVICE';
    ELSE
        v_eat_month_s := date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
        v_eat_month_e := (date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '1 month') AT TIME ZONE 'Africa/Dar_es_Salaam';

        SELECT COUNT(*)::INTEGER INTO v_month_cnt
        FROM public.referrals r
        WHERE r.referrer_user_id = v_referrer_id
          AND r.status = 'REWARDED'
          AND r.rewarded_at >= v_eat_month_s
          AND r.rewarded_at < v_eat_month_e;

        IF v_month_cnt >= 10 THEN
            v_reject := 'MONTHLY_LIMIT_REACHED';
        END IF;
    END IF;

    IF v_reject IS NOT NULL THEN
        INSERT INTO public.referrals (
            referrer_user_id, referred_user_id, referral_code,
            status, reject_reason, rejected_at
        ) VALUES (
            v_referrer_id, v_uid, v_clean_code,
            'REJECTED', v_reject, v_now
        );

        RETURN jsonb_build_object('ok', FALSE, 'status', 'REJECTED', 'message', 'This invite can''t be used');
    END IF;

    SELECT referral_friend_tzs, referral_min_order_tzs
    INTO v_friend_tzs, v_min_order
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_friend_tzs := COALESCE(v_friend_tzs, 2000);
    v_min_order  := COALESCE(v_min_order, 8000);

    v_voucher_id := public._issue_referral_voucher_internal(
        v_uid,
        v_friend_tzs,
        v_min_order,
        'NEW_TO_PLATFORM',
        'Welcome Invite Voucher',
        'Vocha ya Karibu ya Rufaa'
    );

    SELECT code INTO v_voucher_code
    FROM public.promotions
    WHERE id = v_voucher_id;

    INSERT INTO public.referrals (
        referrer_user_id, referred_user_id, referral_code,
        status, friend_voucher_id
    ) VALUES (
        v_referrer_id, v_uid, v_clean_code,
        'PENDING', v_voucher_id
    )
    RETURNING id INTO v_referral_id;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'status', 'PENDING',
        'referral_id', v_referral_id,
        'voucher_id', v_voucher_id,
        'voucher_code', v_voucher_code,
        'amount_tzs', v_friend_tzs,
        'min_order_tzs', v_min_order
    );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_referral_code_secure(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code_secure(TEXT) TO authenticated;

-- 9. 48-hour post-COMPLETED referral reward job (service_role / pg_cron)
CREATE OR REPLACE FUNCTION public.process_referral_rewards_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now          TIMESTAMPTZ := clock_timestamp();
    v_eat_month_s  TIMESTAMPTZ;
    v_eat_month_e  TIMESTAMPTZ;
    v_ref_tzs      INTEGER;
    v_min_order    INTEGER;
    v_r            RECORD;
    v_ord          RECORD;
    v_friend       RECORD;
    v_referrer     RECORD;
    v_month_cnt    INTEGER;
    v_voucher_id   UUID;
    v_rewarded     INTEGER := 0;
    v_qualified    INTEGER := 0;
    v_rejected     INTEGER := 0;
BEGIN
    SELECT referral_referrer_tzs, referral_min_order_tzs
    INTO v_ref_tzs, v_min_order
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_ref_tzs   := COALESCE(v_ref_tzs, 2000);
    v_min_order := COALESCE(v_min_order, 8000);

    v_eat_month_s := date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_eat_month_e := (date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '1 month') AT TIME ZONE 'Africa/Dar_es_Salaam';

    FOR v_r IN
        SELECT *
        FROM public.referrals
        WHERE status IN ('PENDING', 'QUALIFIED')
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
    LOOP
        SELECT o.id, o.completed_at, o.payment_status
        INTO v_ord
        FROM public.orders o
        WHERE o.user_id = v_r.referred_user_id
          AND o.status = 'COMPLETED'
          AND o.payment_status IN ('SUCCESS', 'REFUNDED')
        ORDER BY o.completed_at ASC NULLS LAST, o.created_at ASC
        LIMIT 1;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        -- Refund within 48h (or any refund on qualifying order) -> REJECTED
        IF v_ord.payment_status = 'REFUNDED' OR EXISTS (
            SELECT 1 FROM public.refund_requests rr
            WHERE rr.order_id = v_ord.id
              AND rr.status IN ('APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED')
        ) THEN
            UPDATE public.referrals
            SET status = 'REJECTED',
                reject_reason = 'ORDER_REFUNDED_WITHIN_48H',
                qualifying_order_id = v_ord.id,
                rejected_at = v_now
            WHERE id = v_r.id;
            v_rejected := v_rejected + 1;
            CONTINUE;
        END IF;

        -- Re-check payment phone / device fraud at reward time
        SELECT
            NULLIF(trim(COALESCE(phone, '')), '') AS phone,
            NULLIF(trim(COALESCE(last_payment_phone, '')), '') AS last_payment_phone
        INTO v_friend
        FROM public.profiles WHERE id = v_r.referred_user_id;

        SELECT
            NULLIF(trim(COALESCE(phone, '')), '') AS phone,
            NULLIF(trim(COALESCE(last_payment_phone, '')), '') AS last_payment_phone
        INTO v_referrer
        FROM public.profiles WHERE id = v_r.referrer_user_id;

        IF (
            (v_friend.phone IS NOT NULL AND v_friend.phone IN (v_referrer.phone, v_referrer.last_payment_phone))
            OR (v_friend.last_payment_phone IS NOT NULL AND v_friend.last_payment_phone IN (v_referrer.phone, v_referrer.last_payment_phone))
        ) THEN
            UPDATE public.referrals
            SET status = 'REJECTED',
                reject_reason = 'MATCHING_PAYMENT_PHONE',
                qualifying_order_id = v_ord.id,
                rejected_at = v_now
            WHERE id = v_r.id;
            v_rejected := v_rejected + 1;
            CONTINUE;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.push_devices d1
            JOIN public.push_devices d2 ON d1.device_fingerprint = d2.device_fingerprint
            WHERE d1.user_id = v_r.referred_user_id
              AND d2.user_id = v_r.referrer_user_id
              AND NULLIF(trim(d1.device_fingerprint), '') IS NOT NULL
        ) THEN
            UPDATE public.referrals
            SET status = 'REJECTED',
                reject_reason = 'MATCHING_DEVICE',
                qualifying_order_id = v_ord.id,
                rejected_at = v_now
            WHERE id = v_r.id;
            v_rejected := v_rejected + 1;
            CONTINUE;
        END IF;

        -- Wait full 48 hours after COMPLETED
        IF v_ord.completed_at IS NULL OR v_ord.completed_at > v_now - INTERVAL '48 hours' THEN
            IF v_r.status = 'PENDING' THEN
                UPDATE public.referrals
                SET status = 'QUALIFIED',
                    qualifying_order_id = v_ord.id,
                    qualified_at = COALESCE(qualified_at, v_now)
                WHERE id = v_r.id;
                v_qualified := v_qualified + 1;
            END IF;
            CONTINUE;
        END IF;

        -- Enforce <= 10 rewards per referrer per EAT calendar month
        SELECT COUNT(*)::INTEGER INTO v_month_cnt
        FROM public.referrals r2
        WHERE r2.referrer_user_id = v_r.referrer_user_id
          AND r2.status = 'REWARDED'
          AND r2.rewarded_at >= v_eat_month_s
          AND r2.rewarded_at < v_eat_month_e;

        IF v_month_cnt >= 10 THEN
            UPDATE public.referrals
            SET status = 'REJECTED',
                reject_reason = 'MONTHLY_LIMIT_REACHED',
                qualifying_order_id = v_ord.id,
                rejected_at = v_now
            WHERE id = v_r.id;
            v_rejected := v_rejected + 1;
            CONTINUE;
        END IF;

        -- Issue referrer voucher once
        v_voucher_id := public._issue_referral_voucher_internal(
            v_r.referrer_user_id,
            v_ref_tzs,
            v_min_order,
            'ALL',
            'Referral Reward Voucher',
            'Vocha ya Zawadi ya Rufaa'
        );

        UPDATE public.referrals
        SET status = 'REWARDED',
            qualifying_order_id = v_ord.id,
            referrer_voucher_id = v_voucher_id,
            qualified_at = COALESCE(qualified_at, v_now),
            rewarded_at = v_now
        WHERE id = v_r.id;

        v_rewarded := v_rewarded + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'rewarded', v_rewarded,
        'qualified', v_qualified,
        'rejected', v_rejected
    );
END;
$$;

REVOKE ALL ON FUNCTION public.process_referral_rewards_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_referral_rewards_job() TO service_role;

-- 10. Admin RPCs (support.view for list, settings.edit + audit for amounts)
CREATE OR REPLACE FUNCTION public.admin_list_referrals_secure(
    p_status TEXT DEFAULT NULL,
    p_limit  INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rows  JSONB;
    v_total INTEGER;
    v_set   RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.view');

    SELECT COUNT(*)::INTEGER INTO v_total
    FROM public.referrals r
    WHERE p_status IS NULL OR r.status = p_status;

    SELECT COALESCE(jsonb_agg(row_obj), '[]'::JSONB)
    INTO v_rows
    FROM (
        SELECT jsonb_build_object(
            'id', r.id,
            'referral_code', r.referral_code,
            'status', r.status,
            'reject_reason', r.reject_reason,
            'qualifying_order_id', r.qualifying_order_id,
            'referrer_user_id', r.referrer_user_id,
            'referrer_name', p1.full_name,
            'referred_user_id', r.referred_user_id,
            'referred_name', p2.full_name,
            'created_at', r.created_at,
            'qualified_at', r.qualified_at,
            'rewarded_at', r.rewarded_at,
            'rejected_at', r.rejected_at
        ) AS row_obj
        FROM public.referrals r
        LEFT JOIN public.profiles p1 ON p1.id = r.referrer_user_id
        LEFT JOIN public.profiles p2 ON p2.id = r.referred_user_id
        WHERE p_status IS NULL OR r.status = p_status
        ORDER BY r.created_at DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200))
        OFFSET GREATEST(0, COALESCE(p_offset, 0))
    ) sub;

    SELECT referral_friend_tzs, referral_referrer_tzs, referral_min_order_tzs
    INTO v_set
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    RETURN jsonb_build_object(
        'referrals', v_rows,
        'total', v_total,
        'settings', jsonb_build_object(
            'referral_friend_tzs', COALESCE(v_set.referral_friend_tzs, 2000),
            'referral_referrer_tzs', COALESCE(v_set.referral_referrer_tzs, 2000),
            'referral_min_order_tzs', COALESCE(v_set.referral_min_order_tzs, 8000)
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_referrals_secure(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_referrals_secure(TEXT, INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_referral_settings_secure(
    p_friend_tzs    INTEGER,
    p_referrer_tzs  INTEGER,
    p_min_order_tzs INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor      UUID := auth.uid();
    v_actor_name TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF p_friend_tzs IS NULL OR p_friend_tzs < 0
       OR p_referrer_tzs IS NULL OR p_referrer_tzs < 0
       OR p_min_order_tzs IS NULL OR p_min_order_tzs < 0 THEN
        RAISE EXCEPTION '400 INVALID_AMOUNT: Referral amounts must be non-negative integers.';
    END IF;

    UPDATE public.platform_financial_settings
    SET referral_friend_tzs    = p_friend_tzs,
        referral_referrer_tzs  = p_referrer_tzs,
        referral_min_order_tzs = p_min_order_tzs
    WHERE id = TRUE;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::TEXT,
        COALESCE(v_actor_name, 'Admin'),
        'UPDATE_REFERRAL_SETTINGS',
        'PLATFORM_SETTINGS',
        'platform_financial_settings',
        jsonb_build_object(
            'referral_friend_tzs', p_friend_tzs,
            'referral_referrer_tzs', p_referrer_tzs,
            'referral_min_order_tzs', p_min_order_tzs
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'referral_friend_tzs', p_friend_tzs,
        'referral_referrer_tzs', p_referrer_tzs,
        'referral_min_order_tzs', p_min_order_tzs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_referral_settings_secure(INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_referral_settings_secure(INTEGER, INTEGER, INTEGER) TO authenticated;

-- 11. Cron job registration (unschedule first + mlohub_cron_job_definitions)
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
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

DO $$
BEGIN
    PERFORM cron.unschedule('mlohub_process_referral_rewards');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
    'mlohub_process_referral_rewards',
    '*/15 * * * *',
    $cmd$SELECT public.process_referral_rewards_job();$cmd$
);
