-- Migration: 20261202000006_open_shop_prices_and_daily_limits.sql
-- Description:
--   1. Add restaurant_branches.prices_confirmed_at TIMESTAMPTZ and branch_menu_items.daily_limit INTEGER NULL.
--   2. Update public.branch_menu_item_overrides view to expose operational_status and daily_limit.
--   3. Add indexes for fast Dar es Salaam daily portion lookups.
--   4. Add confirm_branch_prices_secure(UUID), update_branch_item_price_secure(UUID, VARCHAR, INTEGER),
--      set_branch_items_daily_limits_secure(UUID, JSONB), and get_branch_next_opening_time(UUID, TIMESTAMPTZ).
--   5. Split availability RPCs:
--      - get_today_item_availability_public(UUID): anon/authenticated, no sales counts/limits,
--        remaining_today only when <= 3 (NULL otherwise).
--      - get_today_item_availability(UUID): MANAGE_MENU / VIEW_ORDERS members and admins only,
--        returns daily_limit, sold_today, remaining_today, is_sold_out_today, unavailable_until.
--   6. Recreate create_order_secure from 20261202000003 adding:
--      - Auto-recovery for expired timed "Sold out today" (unavailable_until <= v_now).
--      - Daily portion limit check with pg_advisory_xact_lock(branch, item) counting non-cancelled
--        today orders in Africa/Dar_es_Salaam where payment_status = 'SUCCESS' OR created_at > now - 15m.

-- ----------------------------------------------------------------------------
-- 1. SCHEMA CHANGES
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_branches
ADD COLUMN IF NOT EXISTS prices_confirmed_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.branch_menu_items
ADD COLUMN IF NOT EXISTS daily_limit INTEGER NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_branch_menu_items_daily_limit_positive'
          AND conrelid = 'public.branch_menu_items'::regclass
    ) THEN
        ALTER TABLE public.branch_menu_items
        ADD CONSTRAINT chk_branch_menu_items_daily_limit_positive
        CHECK (daily_limit IS NULL OR daily_limit > 0);
    END IF;
END $$;

CREATE OR REPLACE VIEW public.branch_menu_item_overrides AS
SELECT
    id,
    branch_id,
    menu_item_id,
    price_tzs,
    NULL::TEXT AS item_name,
    is_available,
    NULL::BOOLEAN AS is_archived,
    stock_status::public.item_stock_status_enum AS stock_status,
    unavailable_until,
    updated_at,
    operational_status,
    daily_limit
FROM public.branch_menu_items;

GRANT SELECT ON public.branch_menu_item_overrides TO authenticated, anon, service_role;

CREATE INDEX IF NOT EXISTS idx_orders_branch_created_at
    ON public.orders (branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_order_menu
    ON public.order_items (order_id, menu_item_id);

-- ----------------------------------------------------------------------------
-- 2. RPC: confirm_branch_prices_secure
--    Authorized for active members with MANAGE_MENU or platform admins.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_branch_prices_secure(
    p_branch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_branch RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT id, restaurant_id, prices_confirmed_at
    INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    v_is_admin := public.is_admin(v_actor);

    IF NOT v_is_admin AND NOT public.has_restaurant_permission(v_actor, v_branch.restaurant_id, 'MANAGE_MENU') THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_MENU permission required to confirm branch prices.';
    END IF;

    UPDATE public.restaurant_branches
    SET prices_confirmed_at = v_now,
        updated_at = v_now
    WHERE id = p_branch_id;

    INSERT INTO public.menu_verifications (
        restaurant_id,
        branch_id,
        menu_item_id,
        verification_type,
        verified_by,
        verification_source,
        previous_value,
        verified_value,
        created_at
    ) VALUES (
        v_branch.restaurant_id,
        p_branch_id,
        NULL,
        'PRICE',
        v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END,
        jsonb_build_object('prices_confirmed_at', v_branch.prices_confirmed_at),
        jsonb_build_object('prices_confirmed_at', v_now),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'prices_confirmed_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_branch_prices_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_branch_prices_secure(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. RPC: update_branch_item_price_secure
--    Updates branch_menu_items.price_tzs with an audit row in menu_verifications
--    (old price, new price, who, when). For single-branch restaurants, also
--    syncs menu_items.price_tzs.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_branch_item_price_secure(
    p_branch_id    UUID,
    p_menu_item_id VARCHAR(80),
    p_price_tzs    INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_branch RECORD;
    v_item RECORD;
    v_old_branch_price INTEGER := NULL;
    v_old_effective_price INTEGER := 0;
    v_active_branch_count INTEGER := 0;
    v_synced_base BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_price_tzs IS NULL OR p_price_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Price must be a positive integer in TZS.';
    END IF;

    SELECT id, restaurant_id
    INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    v_is_admin := public.is_admin(v_actor);

    IF NOT v_is_admin AND NOT public.has_restaurant_permission(v_actor, v_branch.restaurant_id, 'MANAGE_MENU') THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_MENU permission required to update menu prices.';
    END IF;

    SELECT id, restaurant_id, price_tzs
    INTO v_item
    FROM public.menu_items
    WHERE id = p_menu_item_id
      AND restaurant_id = v_branch.restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Menu item % does not belong to this restaurant.', p_menu_item_id;
    END IF;

    SELECT price_tzs INTO v_old_branch_price
    FROM public.branch_menu_items
    WHERE branch_id = p_branch_id
      AND menu_item_id = p_menu_item_id;

    v_old_effective_price := COALESCE(v_old_branch_price, v_item.price_tzs, 0);

    INSERT INTO public.branch_menu_items (
        branch_id,
        menu_item_id,
        price_tzs,
        last_price_verified_at,
        updated_at
    ) VALUES (
        p_branch_id,
        p_menu_item_id,
        p_price_tzs,
        v_now,
        v_now
    )
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE
    SET price_tzs = EXCLUDED.price_tzs,
        last_price_verified_at = v_now,
        updated_at = v_now;

    SELECT COUNT(*)::INTEGER INTO v_active_branch_count
    FROM public.restaurant_branches
    WHERE restaurant_id = v_branch.restaurant_id
      AND is_active = TRUE;

    IF v_active_branch_count <= 1 THEN
        UPDATE public.menu_items
        SET price_tzs = p_price_tzs,
            last_price_verified_at = v_now,
            updated_at = v_now
        WHERE id = p_menu_item_id;
        v_synced_base := TRUE;
    END IF;

    INSERT INTO public.menu_verifications (
        restaurant_id,
        branch_id,
        menu_item_id,
        verification_type,
        verified_by,
        verification_source,
        previous_value,
        verified_value,
        created_at
    ) VALUES (
        v_branch.restaurant_id,
        p_branch_id,
        p_menu_item_id,
        'PRICE',
        v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END,
        jsonb_build_object(
            'price_tzs', v_old_effective_price,
            'base_price_tzs', v_item.price_tzs,
            'branch_price_tzs', v_old_branch_price
        ),
        jsonb_build_object(
            'price_tzs', p_price_tzs,
            'synced_base_menu_item', v_synced_base
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'menu_item_id', p_menu_item_id,
        'previous_price_tzs', v_old_effective_price,
        'price_tzs', p_price_tzs,
        'synced_base_menu_item', v_synced_base,
        'updated_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_branch_item_price_secure(UUID, VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_branch_item_price_secure(UUID, VARCHAR, INTEGER) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RPC: set_branch_items_daily_limits_secure
--    Sets or clears daily_limit (INTEGER > 0 or NULL) for branch menu items.
--    p_limits is a JSONB array of { "menu_item_id": "...", "daily_limit": 10 | null }.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_branch_items_daily_limits_secure(
    p_branch_id UUID,
    p_limits    JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_branch RECORD;
    v_entry RECORD;
    v_item_price INTEGER;
    v_updated INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_limits IS NULL OR jsonb_typeof(p_limits) <> 'array' THEN
        RAISE EXCEPTION '400 Bad Request: p_limits must be a JSON array.';
    END IF;

    SELECT id, restaurant_id
    INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    v_is_admin := public.is_admin(v_actor);

    IF NOT v_is_admin AND NOT public.has_restaurant_permission(v_actor, v_branch.restaurant_id, 'MANAGE_MENU') THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_MENU permission required to set daily portion limits.';
    END IF;

    FOR v_entry IN
        SELECT * FROM jsonb_to_recordset(p_limits)
            AS (menu_item_id VARCHAR(80), daily_limit INTEGER)
    LOOP
        IF v_entry.daily_limit IS NOT NULL AND v_entry.daily_limit <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: daily_limit must be NULL or greater than 0 for item %.', v_entry.menu_item_id;
        END IF;

        SELECT price_tzs INTO v_item_price
        FROM public.menu_items
        WHERE id = v_entry.menu_item_id
          AND restaurant_id = v_branch.restaurant_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Menu item % does not belong to this restaurant.', v_entry.menu_item_id;
        END IF;

        INSERT INTO public.branch_menu_items (
            branch_id,
            menu_item_id,
            price_tzs,
            daily_limit,
            updated_at
        ) VALUES (
            p_branch_id,
            v_entry.menu_item_id,
            COALESCE(v_item_price, 0),
            v_entry.daily_limit,
            v_now
        )
        ON CONFLICT (branch_id, menu_item_id) DO UPDATE
        SET daily_limit = EXCLUDED.daily_limit,
            updated_at = v_now;

        v_updated := v_updated + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'updated_count', v_updated
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_branch_items_daily_limits_secure(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_branch_items_daily_limits_secure(UUID, JSONB) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. HELPER RPC: get_branch_next_opening_time
--    Uses prompt 22's branch_operating_hours / legacy opening_hours rules in
--    Africa/Dar_es_Salaam to compute the branch's next opening timestamp
--    strictly after today's Dar es Salaam calendar date (days +1..+7).
--    Falls back to tomorrow 06:00 EAT if no hours are configured.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_branch_next_opening_time(
    p_branch_id UUID,
    p_at        TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_local_ts TIMESTAMP;
    v_today DATE;
    v_day_offset INTEGER;
    v_candidate_date DATE;
    v_dow SMALLINT;
    v_open_t TIME;
    v_has_structured BOOLEAN := FALSE;
    v_hours JSONB;
    v_range TEXT;
BEGIN
    v_local_ts := COALESCE(p_at, clock_timestamp()) AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today := v_local_ts::DATE;

    SELECT EXISTS (
        SELECT 1 FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id
    ) INTO v_has_structured;

    IF v_has_structured THEN
        FOR v_day_offset IN 1..7 LOOP
            v_candidate_date := v_today + v_day_offset;
            v_dow := EXTRACT(DOW FROM v_candidate_date)::SMALLINT;

            SELECT MIN(opens_at)
            INTO v_open_t
            FROM public.branch_operating_hours
            WHERE branch_id = p_branch_id
              AND day_of_week = v_dow
              AND is_closed = FALSE
              AND opens_at IS NOT NULL;

            IF v_open_t IS NOT NULL THEN
                RETURN (v_candidate_date + v_open_t) AT TIME ZONE 'Africa/Dar_es_Salaam';
            END IF;
        END LOOP;
    END IF;

    -- Fall back to legacy restaurant_branches.opening_hours JSONB
    SELECT opening_hours INTO v_hours
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF v_hours IS NOT NULL AND v_hours <> '{}'::jsonb THEN
        FOR v_day_offset IN 1..7 LOOP
            v_candidate_date := v_today + v_day_offset;
            v_dow := EXTRACT(DOW FROM v_candidate_date)::SMALLINT;
            v_range := CASE WHEN v_dow BETWEEN 1 AND 5 THEN v_hours->>'mon_fri' ELSE v_hours->>'sat_sun' END;

            IF v_range IS NOT NULL AND trim(v_range) <> '' AND lower(trim(v_range)) <> 'closed' AND position('-' IN v_range) > 0 THEN
                BEGIN
                    v_open_t := split_part(v_range, '-', 1)::TIME;
                    RETURN (v_candidate_date + v_open_t) AT TIME ZONE 'Africa/Dar_es_Salaam';
                EXCEPTION WHEN OTHERS THEN
                    NULL;
                END;
            END IF;
        END LOOP;
    END IF;

    -- Default fallback when unconfigured: tomorrow 06:00 EAT
    RETURN ((v_today + 1) + TIME '06:00:00') AT TIME ZONE 'Africa/Dar_es_Salaam';
END;
$$;

REVOKE ALL ON FUNCTION public.get_branch_next_opening_time(UUID, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_branch_next_opening_time(UUID, TIMESTAMPTZ) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. PUBLIC AVAILABILITY RPC: get_today_item_availability_public
--    Granted to anon & authenticated. Exposes ZERO sales counts or daily limits.
--    Returns ONLY: menu_item_id, is_sold_out_today, and remaining_today ONLY
--    when <= 3 (NULL otherwise).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_today_item_availability_public(
    p_branch_id UUID
)
RETURNS TABLE (
    menu_item_id      VARCHAR(80),
    is_sold_out_today BOOLEAN,
    remaining_today   INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_restaurant_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
BEGIN
    SELECT restaurant_id INTO v_restaurant_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    RETURN QUERY
    WITH sold_counts AS (
        SELECT
            oi.menu_item_id,
            COALESCE(SUM(oi.quantity), 0)::INTEGER AS sold_qty
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id = p_branch_id
          AND o.created_at >= v_dar_day_start
          AND o.created_at < v_dar_day_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND (
              o.payment_status = 'SUCCESS'::public.payment_status_enum
              OR o.created_at > (v_now - INTERVAL '15 minutes')
          )
        GROUP BY oi.menu_item_id
    ),
    evaluated AS (
        SELECT
            mi.id AS item_id,
            bmi.daily_limit,
            COALESCE(sc.sold_qty, 0) AS sold_qty,
            CASE
                WHEN bmi.daily_limit IS NULL THEN NULL::INTEGER
                ELSE GREATEST(bmi.daily_limit - COALESCE(sc.sold_qty, 0), 0)::INTEGER
            END AS calc_remaining,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until > v_now
                AND (
                    bmi.is_available = FALSE
                    OR bmi.stock_status = 'OUT_OF_STOCK'
                    OR bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::public.item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::public.item_stock_status_enum)
                )
            ) AS is_temp_sold_out,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until <= v_now
                AND bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::public.item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::public.item_stock_status_enum)
            ) AS is_expired_temp,
            mi.is_available AS base_available,
            COALESCE(mi.is_archived, FALSE) AS base_archived,
            bmi.id AS override_id,
            bmi.is_available AS branch_available,
            bmi.stock_status AS branch_stock_status,
            bmi.operational_status AS branch_op_status
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_items bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        LEFT JOIN sold_counts sc
            ON sc.menu_item_id = mi.id
        WHERE mi.restaurant_id = v_restaurant_id
          AND COALESCE(mi.is_archived, FALSE) = FALSE
    )
    SELECT
        e.item_id AS menu_item_id,
        (
            e.is_temp_sold_out
            OR e.base_available = FALSE
            OR e.base_archived = TRUE
            OR (
                e.override_id IS NOT NULL
                AND NOT e.is_expired_temp
                AND NOT e.is_temp_sold_out
                AND (
                    e.branch_available = FALSE
                    OR e.branch_stock_status = 'OUT_OF_STOCK'
                    OR e.branch_op_status IN ('UNAVAILABLE_UNTIL_MANUAL'::public.item_stock_status_enum, 'ARCHIVED'::public.item_stock_status_enum)
                )
            )
            OR (e.daily_limit IS NOT NULL AND e.calc_remaining <= 0)
        ) AS is_sold_out_today,
        CASE
            WHEN e.daily_limit IS NOT NULL AND e.calc_remaining <= 3 THEN e.calc_remaining
            ELSE NULL::INTEGER
        END AS remaining_today
    FROM evaluated e;
END;
$$;

REVOKE ALL ON FUNCTION public.get_today_item_availability_public(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_today_item_availability_public(UUID) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. STAFF AVAILABILITY RPC: get_today_item_availability
--    Authorized ONLY for active members with MANAGE_MENU or VIEW_ORDERS,
--    platform admins, or service_role. Returns sold_today & daily_limit.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_today_item_availability(
    p_branch_id UUID
)
RETURNS TABLE (
    menu_item_id             VARCHAR(80),
    daily_limit              INTEGER,
    sold_today               INTEGER,
    remaining_today          INTEGER,
    is_sold_out_today        BOOLEAN,
    is_temporarily_sold_out  BOOLEAN,
    unavailable_until        TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_role TEXT := auth.role();
    v_restaurant_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
BEGIN
    SELECT restaurant_id INTO v_restaurant_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    IF v_role IS DISTINCT FROM 'service_role' THEN
        IF v_actor IS NULL THEN
            RAISE EXCEPTION '401 Unauthorized: Authentication required.';
        END IF;

        IF NOT public.is_admin(v_actor)
           AND NOT public.has_restaurant_permission(v_actor, v_restaurant_id, 'MANAGE_MENU')
           AND NOT public.has_restaurant_permission(v_actor, v_restaurant_id, 'VIEW_ORDERS') THEN
            RAISE EXCEPTION '403 Forbidden: MANAGE_MENU or VIEW_ORDERS permission required.';
        END IF;
    END IF;

    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    RETURN QUERY
    WITH sold_counts AS (
        SELECT
            oi.menu_item_id,
            COALESCE(SUM(oi.quantity), 0)::INTEGER AS sold_qty
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id = p_branch_id
          AND o.created_at >= v_dar_day_start
          AND o.created_at < v_dar_day_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND (
              o.payment_status = 'SUCCESS'::public.payment_status_enum
              OR o.created_at > (v_now - INTERVAL '15 minutes')
          )
        GROUP BY oi.menu_item_id
    ),
    evaluated AS (
        SELECT
            mi.id AS item_id,
            bmi.daily_limit,
            COALESCE(sc.sold_qty, 0) AS sold_qty,
            CASE
                WHEN bmi.daily_limit IS NULL THEN NULL::INTEGER
                ELSE GREATEST(bmi.daily_limit - COALESCE(sc.sold_qty, 0), 0)::INTEGER
            END AS calc_remaining,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until > v_now
                AND (
                    bmi.is_available = FALSE
                    OR bmi.stock_status = 'OUT_OF_STOCK'
                    OR bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::public.item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::public.item_stock_status_enum)
                )
            ) AS is_temp_sold_out,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until <= v_now
                AND bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::public.item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::public.item_stock_status_enum)
            ) AS is_expired_temp,
            mi.is_available AS base_available,
            COALESCE(mi.is_archived, FALSE) AS base_archived,
            bmi.id AS override_id,
            bmi.is_available AS branch_available,
            bmi.stock_status AS branch_stock_status,
            bmi.operational_status AS branch_op_status,
            bmi.unavailable_until AS item_unavail_until
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_items bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        LEFT JOIN sold_counts sc
            ON sc.menu_item_id = mi.id
        WHERE mi.restaurant_id = v_restaurant_id
          AND COALESCE(mi.is_archived, FALSE) = FALSE
    )
    SELECT
        e.item_id AS menu_item_id,
        e.daily_limit,
        e.sold_qty AS sold_today,
        e.calc_remaining AS remaining_today,
        (
            e.is_temp_sold_out
            OR e.base_available = FALSE
            OR e.base_archived = TRUE
            OR (
                e.override_id IS NOT NULL
                AND NOT e.is_expired_temp
                AND NOT e.is_temp_sold_out
                AND (
                    e.branch_available = FALSE
                    OR e.branch_stock_status = 'OUT_OF_STOCK'
                    OR e.branch_op_status IN ('UNAVAILABLE_UNTIL_MANUAL'::public.item_stock_status_enum, 'ARCHIVED'::public.item_stock_status_enum)
                )
            )
            OR (e.daily_limit IS NOT NULL AND e.calc_remaining <= 0)
        ) AS is_sold_out_today,
        e.is_temp_sold_out AS is_temporarily_sold_out,
        CASE WHEN e.is_temp_sold_out THEN e.item_unavail_until ELSE NULL::TIMESTAMPTZ END AS unavailable_until
    FROM evaluated e;
END;
$$;

REVOKE ALL ON FUNCTION public.get_today_item_availability(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_today_item_availability(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. RECREATE: public.create_order_secure (from 20261202000003)
--    ONLY changes:
--    (a) Auto-recover expired timed "Sold out today" (operational_status in
--        SOLD_OUT_TEMPORARILY/TEMPORARILY_UNAVAILABLE and unavailable_until <= v_now).
--    (b) Daily portion limit enforcement: pg_advisory_xact_lock(branch, item) in
--        deterministic menu_item_id order, counting today's non-cancelled orders
--        in Africa/Dar_es_Salaam where payment_status = 'SUCCESS' OR
--        created_at > v_now - 15 minutes; raises 'DAILY_LIMIT_REACHED' on overflow.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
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
    -- Validate exact fulfillment type at very top before any other work
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    -- Block suspended users authoritatively
    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    -- Check maintenance mode
    SELECT maintenance_mode INTO v_maintenance
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    -- Load authoritative financial settings from database singleton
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

    -- Enforce branch operational mode (CLOSED or active PAUSED rejected; BUSY still accepts)
    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    -- Enforce branch opening hours in Africa/Dar_es_Salaam (unconfigured hours = open)
    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    -- DELIVERY PRICING & ROUTE QUOTE VALIDATION
    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            -- Authoritative Route-Based Quote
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

            v_delivery_fee := v_zone.fee_tzs;
            v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        -- Takeaway / Dine-In has ZERO delivery fee
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || substr(md5(random()::text), 1, 4);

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
            COALESCE(bmi.item_name, mi.item_name),
            bmi.daily_limit
        INTO
            v_item_name,
            v_item_daily_limit
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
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

    -- Loop over items and calculate authoritative subtotal including validated modifiers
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
            -- Temporary "Sold out today" has reached its next opening time; respect only base menu availability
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

        -- Validate modifiers server-side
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

    -- Enforce authoritative minimum order limits
    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        -- Takeaway / Dine-In global minimum
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    -- Compute authoritative customer service fee via exact integer engine
    v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    -- Insert authoritative public.orders record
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
        v_now,
        v_now
    );

    -- Atomically consume quote if applicable
    IF p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now,
            consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    -- Insert order items with validated modifier snapshots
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

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) TO authenticated, service_role;
