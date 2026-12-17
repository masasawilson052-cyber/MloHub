-- ============================================================================
-- P7-1 (Part 2): Promotions tables, RLS, kill switch / daily cap,
-- single _price_order_internal engine, preview_order_pricing_secure,
-- and create_order_secure (with p_promotion_code).
-- ============================================================================

-- 1. Permission catalogue & platform switches
INSERT INTO public.admin_role_permissions (role, permission)
VALUES
    ('SUPER_ADMIN'::public.user_role_enum, 'promotions.manage'),
    ('OPERATIONS'::public.user_role_enum,  'promotions.manage')
ON CONFLICT (role, permission) DO NOTHING;

ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS promotions_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS promotion_daily_cap_tzs BIGINT NOT NULL DEFAULT 0
    CHECK (promotion_daily_cap_tzs >= 0);

-- 2. Promotions & Redemptions tables
CREATE TABLE IF NOT EXISTS public.promotions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type          VARCHAR(20) NOT NULL CHECK (owner_type IN ('PLATFORM', 'RESTAURANT')),
    restaurant_id       VARCHAR(80) NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    branch_ids          UUID[] NULL,
    kind                VARCHAR(40) NOT NULL CHECK (kind IN (
                            'SPEND_X_SAVE_Y', 'FREE_DELIVERY', 'DISH_DEAL',
                            'FIRST_ORDER_AT_RESTAURANT', 'PLATFORM_VOUCHER'
                        )),
    audience            VARCHAR(30) NOT NULL DEFAULT 'ALL' CHECK (audience IN (
                            'ALL', 'NEW_TO_RESTAURANT', 'NEW_TO_PLATFORM', 'LAPSED_60D'
                        )),
    min_subtotal_tzs    INTEGER NOT NULL DEFAULT 0 CHECK (min_subtotal_tzs >= 0),
    discount_percent    INTEGER NULL CHECK (discount_percent IS NULL OR (discount_percent BETWEEN 1 AND 50)),
    discount_fixed_tzs  INTEGER NULL CHECK (discount_fixed_tzs IS NULL OR discount_fixed_tzs > 0),
    max_discount_tzs    INTEGER NULL CHECK (max_discount_tzs IS NULL OR max_discount_tzs > 0),
    menu_item_id        VARCHAR(80) NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
    restaurant_share_pct INTEGER NOT NULL CHECK (restaurant_share_pct BETWEEN 0 AND 100),
    platform_share_pct  INTEGER NOT NULL CHECK (platform_share_pct BETWEEN 0 AND 100),
    budget_tzs          BIGINT NULL CHECK (budget_tzs IS NULL OR budget_tzs > 0),
    spent_tzs           BIGINT NOT NULL DEFAULT 0 CHECK (spent_tzs >= 0),
    per_customer_limit  INTEGER NOT NULL DEFAULT 1 CHECK (per_customer_limit >= 1),
    daypart_start       TIME NULL,
    daypart_end         TIME NULL,
    starts_at           TIMESTAMPTZ NOT NULL,
    ends_at             TIMESTAMPTZ NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
    code                VARCHAR(40) NULL,
    title_en            TEXT NULL,
    title_sw            TEXT NULL,
    created_by          UUID NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT promotions_owner_rest_chk CHECK (owner_type <> 'RESTAURANT' OR restaurant_id IS NOT NULL),
    CONSTRAINT promotions_share_sum_chk CHECK (restaurant_share_pct + platform_share_pct = 100),
    CONSTRAINT promotions_discount_value_chk CHECK (
        kind = 'FREE_DELIVERY' OR discount_percent IS NOT NULL OR discount_fixed_tzs IS NOT NULL
    ),
    CONSTRAINT promotions_dish_deal_item_chk CHECK (kind <> 'DISH_DEAL' OR menu_item_id IS NOT NULL),
    CONSTRAINT promotions_window_chk CHECK (ends_at > starts_at),
    CONSTRAINT promotions_code_upper_chk CHECK (code IS NULL OR (code = upper(trim(code)) AND length(code) >= 2))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_promotions_unique_code
    ON public.promotions (upper(trim(code)))
    WHERE code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_promotions_active_lookup
    ON public.promotions (status, starts_at, ends_at, restaurant_id);

CREATE TABLE IF NOT EXISTS public.promotion_redemptions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    promotion_id            UUID NOT NULL REFERENCES public.promotions(id) ON DELETE RESTRICT,
    order_id                VARCHAR(80) NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES public.profiles(id),
    payer_phone             VARCHAR(30) NULL,
    discount_tzs            INTEGER NOT NULL CHECK (discount_tzs >= 0),
    restaurant_funded_tzs   INTEGER NOT NULL DEFAULT 0 CHECK (restaurant_funded_tzs >= 0),
    platform_funded_tzs     INTEGER NOT NULL DEFAULT 0 CHECK (platform_funded_tzs >= 0),
    status                  VARCHAR(20) NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'REVERSED')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    reversed_at             TIMESTAMPTZ NULL,
    CONSTRAINT promotion_redemptions_split_chk CHECK (restaurant_funded_tzs + platform_funded_tzs = discount_tzs)
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo_user
    ON public.promotion_redemptions (promotion_id, user_id, status);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo_phone
    ON public.promotion_redemptions (promotion_id, payer_phone, status)
    WHERE payer_phone IS NOT NULL;

-- Safe public view (omits budget_tzs, spent_tzs, created_by)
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
  AND ends_at > clock_timestamp();

GRANT SELECT ON public.active_promotions_public TO anon, authenticated;

ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotion_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage promotions read" ON public.promotions;
CREATE POLICY "Admins manage promotions read"
    ON public.promotions FOR SELECT TO authenticated
    USING (public.has_admin_permission('promotions.manage'));

DROP POLICY IF EXISTS "Restaurant members read own promotions" ON public.promotions;
CREATE POLICY "Restaurant members read own promotions"
    ON public.promotions FOR SELECT TO authenticated
    USING (restaurant_id IS NOT NULL AND public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Customers read own promotion_redemptions" ON public.promotion_redemptions;
CREATE POLICY "Customers read own promotion_redemptions"
    ON public.promotion_redemptions FOR SELECT TO authenticated
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Restaurant members read own promotion_redemptions" ON public.promotion_redemptions;
CREATE POLICY "Restaurant members read own promotion_redemptions"
    ON public.promotion_redemptions FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.promotions p
        WHERE p.id = promotion_redemptions.promotion_id
          AND p.restaurant_id IS NOT NULL
          AND public.is_restaurant_member(p.restaurant_id)
    ));

DROP POLICY IF EXISTS "Admins read promotion_redemptions" ON public.promotion_redemptions;
CREATE POLICY "Admins read promotion_redemptions"
    ON public.promotion_redemptions FOR SELECT TO authenticated
    USING (public.has_admin_permission('promotions.manage') OR public.has_admin_permission('finance.view'));

-- 3. Order, snapshot & receipt discount columns
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS discount_tzs INTEGER NOT NULL DEFAULT 0 CHECK (discount_tzs >= 0),
    ADD COLUMN IF NOT EXISTS restaurant_funded_discount_tzs INTEGER NOT NULL DEFAULT 0 CHECK (restaurant_funded_discount_tzs >= 0),
    ADD COLUMN IF NOT EXISTS platform_funded_discount_tzs INTEGER NOT NULL DEFAULT 0 CHECK (platform_funded_discount_tzs >= 0),
    ADD COLUMN IF NOT EXISTS promotion_id UUID NULL REFERENCES public.promotions(id) ON DELETE SET NULL;

DO $$ BEGIN
    ALTER TABLE public.orders
        ADD CONSTRAINT orders_discount_split_chk
        CHECK (restaurant_funded_discount_tzs + platform_funded_discount_tzs = discount_tzs);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.order_financial_snapshots
    ADD COLUMN IF NOT EXISTS restaurant_funded_discount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (restaurant_funded_discount_tzs >= 0),
    ADD COLUMN IF NOT EXISTS platform_funded_discount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (platform_funded_discount_tzs >= 0);

ALTER TABLE public.payment_receipts
    ADD COLUMN IF NOT EXISTS discount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (discount_tzs >= 0);

-- 4. Promotion management RPCs (writes only via RPC)
CREATE OR REPLACE FUNCTION public.create_promotion_secure(
    p_owner_type            VARCHAR(20),
    p_kind                  VARCHAR(40),
    p_starts_at             TIMESTAMPTZ,
    p_ends_at               TIMESTAMPTZ,
    p_restaurant_id         VARCHAR(80) DEFAULT NULL,
    p_branch_ids            UUID[] DEFAULT NULL,
    p_audience              VARCHAR(30) DEFAULT 'ALL',
    p_min_subtotal_tzs      INTEGER DEFAULT 0,
    p_discount_percent      INTEGER DEFAULT NULL,
    p_discount_fixed_tzs    INTEGER DEFAULT NULL,
    p_max_discount_tzs      INTEGER DEFAULT NULL,
    p_menu_item_id          VARCHAR(80) DEFAULT NULL,
    p_restaurant_share_pct  INTEGER DEFAULT 100,
    p_platform_share_pct    INTEGER DEFAULT 0,
    p_budget_tzs            BIGINT DEFAULT NULL,
    p_per_customer_limit    INTEGER DEFAULT 1,
    p_daypart_start         TIME DEFAULT NULL,
    p_daypart_end           TIME DEFAULT NULL,
    p_status                VARCHAR(20) DEFAULT 'ACTIVE',
    p_code                  VARCHAR(40) DEFAULT NULL,
    p_title_en              TEXT DEFAULT NULL,
    p_title_sw              TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_clean_code VARCHAR(40) := NULLIF(upper(trim(COALESCE(p_code, ''))), '');
    v_promo_id UUID;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_actor IS NULL THEN
            RAISE EXCEPTION '401 Unauthorized: Authentication required.';
        END IF;

        v_is_admin := public.has_admin_permission('promotions.manage');
        IF NOT v_is_admin THEN
            IF p_owner_type <> 'RESTAURANT' OR p_restaurant_id IS NULL
               OR NOT public.is_restaurant_member(p_restaurant_id)
               OR p_platform_share_pct <> 0 OR p_restaurant_share_pct <> 100 THEN
                RAISE EXCEPTION '403 Forbidden: ADMIN_PERMISSION_REQUIRED: promotions.manage or restaurant membership (100%% restaurant-funded) required.';
            END IF;
        END IF;
    END IF;

    INSERT INTO public.promotions (
        owner_type, restaurant_id, branch_ids, kind, audience,
        min_subtotal_tzs, discount_percent, discount_fixed_tzs, max_discount_tzs,
        menu_item_id, restaurant_share_pct, platform_share_pct,
        budget_tzs, per_customer_limit, daypart_start, daypart_end,
        starts_at, ends_at, status, code, title_en, title_sw, created_by
    ) VALUES (
        p_owner_type, p_restaurant_id, p_branch_ids, p_kind, COALESCE(p_audience, 'ALL'),
        COALESCE(p_min_subtotal_tzs, 0), p_discount_percent, p_discount_fixed_tzs, p_max_discount_tzs,
        p_menu_item_id, p_restaurant_share_pct, p_platform_share_pct,
        p_budget_tzs, COALESCE(p_per_customer_limit, 1), p_daypart_start, p_daypart_end,
        p_starts_at, p_ends_at, COALESCE(p_status, 'ACTIVE'), v_clean_code, p_title_en, p_title_sw, v_actor
    )
    RETURNING id INTO v_promo_id;

    RETURN jsonb_build_object('success', TRUE, 'promotion_id', v_promo_id, 'code', v_clean_code);
END;
$$;

REVOKE ALL ON FUNCTION public.create_promotion_secure(VARCHAR, VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID[], VARCHAR, INTEGER, INTEGER, INTEGER, INTEGER, VARCHAR, INTEGER, INTEGER, BIGINT, INTEGER, TIME, TIME, VARCHAR, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_promotion_secure(VARCHAR, VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID[], VARCHAR, INTEGER, INTEGER, INTEGER, INTEGER, VARCHAR, INTEGER, INTEGER, BIGINT, INTEGER, TIME, TIME, VARCHAR, VARCHAR, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_promotion_status_secure(
    p_promotion_id UUID,
    p_status       VARCHAR(20)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_promo RECORD;
BEGIN
    SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Promotion % not found.', p_promotion_id;
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF NOT public.has_admin_permission('promotions.manage') THEN
            IF v_promo.owner_type <> 'RESTAURANT' OR v_promo.restaurant_id IS NULL
               OR NOT public.is_restaurant_member(v_promo.restaurant_id) THEN
                RAISE EXCEPTION '403 Forbidden: ADMIN_PERMISSION_REQUIRED: Not authorized to update promotion.';
            END IF;
        END IF;
    END IF;

    UPDATE public.promotions
    SET status = p_status, updated_at = clock_timestamp()
    WHERE id = p_promotion_id;

    RETURN jsonb_build_object('success', TRUE, 'promotion_id', p_promotion_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.update_promotion_status_secure(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_promotion_status_secure(UUID, VARCHAR) TO authenticated, service_role;

-- 5. Single authoritative pricing helper (Rule L: shared by preview and create_order_secure)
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

-- 6. Customer pricing preview RPC (uses _price_order_internal; zero duplicated logic)
CREATE OR REPLACE FUNCTION public.preview_order_pricing_secure(
    p_branch_id         UUID,
    p_items             JSONB,
    p_fulfillment_type  VARCHAR(30) DEFAULT 'Delivery',
    p_delivery_quote_id UUID DEFAULT NULL,
    p_delivery_zone_id  UUID DEFAULT NULL,
    p_payment_method    public.payment_method_enum DEFAULT NULL,
    p_promotion_code    VARCHAR(40) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN public._price_order_internal(
        p_user_id           => auth.uid(),
        p_branch_id         => p_branch_id,
        p_items             => p_items,
        p_fulfillment_type  => p_fulfillment_type,
        p_delivery_quote_id => p_delivery_quote_id,
        p_delivery_zone_id  => p_delivery_zone_id,
        p_payment_method    => p_payment_method,
        p_promotion_code    => p_promotion_code,
        p_for_checkout      => FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_order_pricing_secure(UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_order_pricing_secure(UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR) TO authenticated, service_role;

-- 7. Single create_order_secure (drop 9-arg, replace with 10-arg using _price_order_internal)
DROP FUNCTION IF EXISTS public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum
);

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL,
    p_idempotency_key       VARCHAR(120) DEFAULT NULL,
    p_payment_method        public.payment_method_enum DEFAULT NULL,
    p_promotion_code        VARCHAR(40)  DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_existing_order RECORD;
    v_clean_idem_key VARCHAR(120) := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_cash_elig JSONB;
    v_pricing JSONB;
    v_restaurant_id VARCHAR(80);
    v_accept_timeout_minutes INTEGER := 10;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_fee INTEGER := 0;
    v_discount_tzs INTEGER := 0;
    v_rest_disc INTEGER := 0;
    v_plat_disc INTEGER := 0;
    v_promo_id UUID := NULL;
    v_total INTEGER := 0;
    v_comm_bps INTEGER := 800;
    v_comm_base INTEGER := 0;
    v_policy_id UUID := NULL;
    v_comm_reason TEXT := 'DEFAULT';
    v_comm_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_owner_id UUID := NULL;
    v_user_phone TEXT := NULL;
    v_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_prep_quote INTEGER := NULL;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF v_clean_idem_key IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('order_idem:' || v_user_id::text),
            hashtext(v_clean_idem_key)
        );

        SELECT
            id, order_number, subtotal_tzs, service_fee_tzs,
            delivery_fee_tzs, discount_tzs, restaurant_funded_discount_tzs,
            platform_funded_discount_tzs, promotion_id, total_tzs,
            dining_option, payment_method, payment_status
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
                'discount_tzs', v_existing_order.discount_tzs,
                'restaurant_funded_discount_tzs', v_existing_order.restaurant_funded_discount_tzs,
                'platform_funded_discount_tzs', v_existing_order.platform_funded_discount_tzs,
                'promotion_id', v_existing_order.promotion_id,
                'total_tzs', v_existing_order.total_tzs,
                'fulfillment_type', v_existing_order.dining_option,
                'payment_method', v_existing_order.payment_method,
                'payment_status', v_existing_order.payment_status
            );
        END IF;
    END IF;

    IF v_is_cash THEN
        PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;
    END IF;

    v_pricing := public._price_order_internal(
        p_user_id           => v_user_id,
        p_branch_id         => p_branch_id,
        p_items             => p_items,
        p_fulfillment_type  => p_fulfillment_type,
        p_delivery_quote_id => p_delivery_quote_id,
        p_delivery_zone_id  => p_delivery_zone_id,
        p_payment_method    => p_payment_method,
        p_promotion_code    => p_promotion_code,
        p_for_checkout      => TRUE
    );

    v_restaurant_id          := v_pricing->>'restaurant_id';
    v_subtotal               := (v_pricing->>'subtotal_tzs')::INTEGER;
    v_service_fee            := (v_pricing->>'service_fee_tzs')::INTEGER;
    v_delivery_fee           := (v_pricing->>'delivery_fee_tzs')::INTEGER;
    v_discount_tzs           := (v_pricing->>'discount_tzs')::INTEGER;
    v_rest_disc              := (v_pricing->>'restaurant_funded_discount_tzs')::INTEGER;
    v_plat_disc              := (v_pricing->>'platform_funded_discount_tzs')::INTEGER;
    v_promo_id               := NULLIF(v_pricing->>'promotion_id', '')::UUID;
    v_total                  := (v_pricing->>'total_tzs')::INTEGER;
    v_accept_timeout_minutes := COALESCE((v_pricing->>'accept_timeout_minutes')::INTEGER, 10);
    v_quote_distance         := (v_pricing->>'quote_distance_meters')::INTEGER;
    v_quote_duration         := (v_pricing->>'quote_duration_seconds')::INTEGER;
    v_quote_dest_lat         := (v_pricing->>'quote_dest_lat')::DOUBLE PRECISION;
    v_quote_dest_lng         := (v_pricing->>'quote_dest_lng')::DOUBLE PRECISION;

    IF v_is_cash THEN
        v_cash_elig := public.check_cash_eligibility(p_branch_id, v_total);
        IF COALESCE((v_cash_elig->>'eligible')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION '403 Forbidden: CASH_NOT_ELIGIBLE:%', COALESCE(v_cash_elig->>'reason_code', 'NOT_ELIGIBLE');
        END IF;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_status, payment_method, accept_by_at,
        subtotal_tzs, service_fee_tzs, total_tzs, delivery_fee_tzs,
        discount_tzs, restaurant_funded_discount_tzs, platform_funded_discount_tzs, promotion_id,
        dining_option, delivery_address, special_instructions,
        delivery_quote_id, delivery_distance_meters, delivery_duration_seconds,
        delivery_destination_latitude, delivery_destination_longitude,
        estimated_prep_minutes, idempotency_key, created_at, updated_at
    ) VALUES (
        v_order_id, v_order_number, v_user_id, v_restaurant_id, p_branch_id,
        'PENDING',
        CASE WHEN v_is_cash THEN 'PENDING_CASH'::public.payment_status_enum ELSE 'PENDING'::public.payment_status_enum END,
        p_payment_method,
        CASE WHEN v_is_cash THEN v_now + make_interval(mins => v_accept_timeout_minutes) ELSE NULL END,
        v_subtotal, v_service_fee, v_total, v_delivery_fee,
        v_discount_tzs, v_rest_disc, v_plat_disc, v_promo_id,
        p_fulfillment_type, p_delivery_address, p_special_instructions,
        CASE WHEN p_fulfillment_type = 'Delivery' THEN p_delivery_quote_id ELSE NULL END,
        v_quote_distance, v_quote_duration,
        v_quote_dest_lat, v_quote_dest_lng,
        v_prep_quote, v_clean_idem_key, v_now, v_now
    );

    IF v_promo_id IS NOT NULL AND v_discount_tzs > 0 THEN
        SELECT COALESCE(NULLIF(trim(last_payment_phone), ''), NULLIF(trim(phone), ''))
        INTO v_user_phone
        FROM public.profiles WHERE id = v_user_id;

        INSERT INTO public.promotion_redemptions (
            promotion_id, order_id, user_id, payer_phone,
            discount_tzs, restaurant_funded_tzs, platform_funded_tzs, status
        ) VALUES (
            v_promo_id, v_order_id, v_user_id, v_user_phone,
            v_discount_tzs, v_rest_disc, v_plat_disc, 'APPLIED'
        );

        UPDATE public.promotions
        SET spent_tzs = spent_tzs + v_discount_tzs,
            status = CASE
                WHEN budget_tzs IS NOT NULL AND (spent_tzs + v_discount_tzs) >= budget_tzs THEN 'ENDED'
                ELSE status
            END,
            updated_at = v_now
        WHERE id = v_promo_id;
    END IF;

    IF p_fulfillment_type = 'Delivery' AND p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now, consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT COALESCE(bmi.price_tzs, mi.price_tzs), COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_mod_snapshot := v_mod_result->'snapshot';
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        INSERT INTO public.order_items (
            id, order_id, menu_item_id, item_name, item_name_snapshot,
            unit_price_tzs, price_snapshot, quantity, total_price_tzs,
            special_notes, selected_modifiers
        ) VALUES (
            'item_ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16),
            v_order_id, v_item.menu_item_id, v_item_name, v_item_name,
            v_trusted_unit_price, v_trusted_unit_price, v_item.quantity,
            v_trusted_unit_price * v_item.quantity, v_item.special_notes, v_mod_snapshot
        );
    END LOOP;

    IF v_is_cash THEN
        SELECT bps, policy_id, reason
        INTO v_comm_bps, v_policy_id, v_comm_reason
        FROM public.resolve_commission_bps(v_restaurant_id, p_fulfillment_type, v_now);

        v_comm_bps := COALESCE(v_comm_bps, 800);
        v_comm_reason := COALESCE(v_comm_reason, 'DEFAULT');
        v_comm_base := GREATEST(0, v_subtotal - v_rest_disc);
        v_comm_tzs := (v_comm_base * v_comm_bps + 5000) / 10000;
        v_net_payable_tzs := GREATEST(0, v_subtotal - v_rest_disc - v_comm_tzs + v_delivery_fee);

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            restaurant_funded_discount_tzs, platform_funded_discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order_id, v_restaurant_id, NULL, v_subtotal,
            v_service_fee, v_delivery_fee, v_discount_tzs,
            v_rest_disc, v_plat_disc,
            v_comm_tzs, v_net_payable_tzs, v_policy_id,
            v_comm_bps, 'TZS', v_comm_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        SELECT owner_id INTO v_owner_id FROM public.restaurants WHERE id = v_restaurant_id;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id,
            payload, idempotency_key, priority, communication_class
        ) VALUES (
            'ORDER_CREATED'::public.notification_event_type_enum,
            'ORDER',
            v_order_id,
            jsonb_build_object(
                'order_id', v_order_id,
                'order_number', v_order_number,
                'restaurant_id', v_restaurant_id,
                'branch_id', p_branch_id,
                'payment_method', 'CASH',
                'total_tzs', v_total,
                'recipient_user_id', v_owner_id
            ),
            'cash_order_created:' || v_order_id,
            'HIGH'::public.notification_priority_enum,
            'TRANSACTIONAL'::public.communication_class_enum
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                order_id, restaurant_id, action_type, data
            ) VALUES (
                v_owner_id, 'NEW_CASH_ORDER', 'ORDER',
                'New cash order ' || v_order_number,
                'Oda mpya ya taslimu ' || v_order_number,
                'Cash on delivery order for TZS ' || v_total::TEXT || '. Manual acceptance required.',
                'Oda ya malipo ya taslimu ya TZS ' || v_total::TEXT || '. Inahitaji kukubaliwa.',
                v_order_id, v_restaurant_id, 'OPEN_ORDER',
                jsonb_build_object('order_id', v_order_id, 'payment_method', 'CASH', 'total_tzs', v_total)
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent_replay', FALSE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'discount_tzs', v_discount_tzs,
        'restaurant_funded_discount_tzs', v_rest_disc,
        'platform_funded_discount_tzs', v_plat_disc,
        'promotion_id', v_promo_id,
        'promotion_warning', v_pricing->'promotion_warning',
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type,
        'payment_method', p_payment_method,
        'payment_status', CASE WHEN v_is_cash THEN 'PENDING_CASH' ELSE 'PENDING' END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR) TO authenticated, service_role;
