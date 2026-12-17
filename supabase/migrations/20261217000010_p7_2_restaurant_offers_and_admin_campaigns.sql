-- ============================================================================
-- P7-2 (Part 2): Restaurant Offers Portal, Price-Inflation Guard,
-- Admin Campaigns & Boosts, COMPLETED-only Results, and Budget 80% Staff Alert.
-- ============================================================================

-- 1. Menu item price history table + trigger (price-inflation guard)
CREATE TABLE IF NOT EXISTS public.menu_item_price_history (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    menu_item_id  VARCHAR(80) NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
    old_price_tzs INTEGER NOT NULL,
    new_price_tzs INTEGER NOT NULL,
    changed_by    UUID NULL,
    changed_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_menu_item_price_history_item_time
    ON public.menu_item_price_history (menu_item_id, changed_at DESC);

ALTER TABLE public.menu_item_price_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and restaurant members read price history" ON public.menu_item_price_history;
CREATE POLICY "Admins and restaurant members read price history"
    ON public.menu_item_price_history FOR SELECT TO authenticated
    USING (
        public.has_admin_permission('promotions.manage')
        OR EXISTS (
            SELECT 1 FROM public.menu_items mi
            WHERE mi.id = menu_item_price_history.menu_item_id
              AND public.is_restaurant_member(mi.restaurant_id)
        )
    );

CREATE OR REPLACE FUNCTION public._trg_record_menu_item_price_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.price_tzs IS DISTINCT FROM OLD.price_tzs THEN
        INSERT INTO public.menu_item_price_history (
            menu_item_id, old_price_tzs, new_price_tzs, changed_by, changed_at
        ) VALUES (
            NEW.id, COALESCE(OLD.price_tzs, 0), COALESCE(NEW.price_tzs, 0), auth.uid(), clock_timestamp()
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_menu_item_price_change ON public.menu_items;
CREATE TRIGGER trg_record_menu_item_price_change
    AFTER UPDATE OF price_tzs ON public.menu_items
    FOR EACH ROW
    EXECUTE FUNCTION public._trg_record_menu_item_price_change();

-- 2. Staff alert permissions, route & template for ADMIN_PROMO_BUDGET_80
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
        ('ADMIN_PROMO_BUDGET_80',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, version, is_active)
VALUES
    ('ADMIN_PROMO_BUDGET_80', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('ADMIN_PROMO_BUDGET_80', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE)
ON CONFLICT (event_type, channel, locale)
DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template  = EXCLUDED.body_template,
    is_active      = TRUE;

-- 3. Budget 80% staff alert helper (called when platform-funded promo spend occurs)
CREATE OR REPLACE FUNCTION public.check_promo_budget_80_alert_internal()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_day_start TIMESTAMPTZ := (v_today::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_day_end TIMESTAMPTZ := ((v_today + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_cap BIGINT := 0;
    v_spent BIGINT := 0;
    v_emitted INTEGER := 0;
BEGIN
    SELECT COALESCE(promotion_daily_cap_tzs, 0) INTO v_cap
    FROM public.platform_financial_settings WHERE id = TRUE;

    IF v_cap <= 0 THEN
        RETURN jsonb_build_object('triggered', FALSE, 'reason', 'CAP_ZERO');
    END IF;

    SELECT COALESCE(SUM(pr.platform_funded_tzs), 0)::BIGINT INTO v_spent
    FROM public.promotion_redemptions pr
    WHERE pr.status = 'APPLIED'
      AND pr.created_at >= v_day_start
      AND pr.created_at < v_day_end;

    IF (v_spent * 100) >= (v_cap * 80) THEN
        v_emitted := public._emit_staff_alert_internal(
            p_event_type => 'ADMIN_PROMO_BUDGET_80',
            p_title_en   => 'Promo daily budget at 80%+',
            p_title_sw   => 'Bajeti ya ofa ya leo imefikia 80%+',
            p_body_en    => 'Platform promo spend today is TZS ' || v_spent::TEXT || ' of TZS ' || v_cap::TEXT || ' cap.',
            p_body_sw    => 'Matumizi ya ofa leo ni TZS ' || v_spent::TEXT || ' kati ya kikomo cha TZS ' || v_cap::TEXT || '.',
            p_dedupe_key => 'promo_budget_80:' || v_today::TEXT,
            p_data       => jsonb_build_object('spent_today_tzs', v_spent, 'daily_cap_tzs', v_cap, 'date', v_today)
        );
        RETURN jsonb_build_object('triggered', TRUE, 'spent_today_tzs', v_spent, 'daily_cap_tzs', v_cap, 'alert_emitted', v_emitted);
    END IF;

    RETURN jsonb_build_object('triggered', FALSE, 'spent_today_tzs', v_spent, 'daily_cap_tzs', v_cap);
END;
$$;

REVOKE ALL ON FUNCTION public.check_promo_budget_80_alert_internal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_promo_budget_80_alert_internal() TO service_role;

-- 4. Restaurant-side helper: verify OWNER or MANAGER membership
CREATE OR REPLACE FUNCTION public._require_restaurant_offer_manager(p_restaurant_id VARCHAR(80))
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF auth.role() = 'service_role' THEN
        RETURN v_uid;
    END IF;
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.restaurant_members rm
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.user_id = v_uid
          AND rm.is_active = TRUE
          AND COALESCE(rm.status, 'ACTIVE') = 'ACTIVE'
          AND rm.role IN ('OWNER', 'MANAGER')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: OWNER_OR_MANAGER_REQUIRED: Only restaurant OWNER or MANAGER can manage offers.';
    END IF;
    RETURN v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public._require_restaurant_offer_manager(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._require_restaurant_offer_manager(VARCHAR) TO service_role;

-- 5. Restaurant offer RPCs
CREATE OR REPLACE FUNCTION public.create_restaurant_promotion_secure(
    p_restaurant_id         VARCHAR(80),
    p_kind                  VARCHAR(40),
    p_starts_at             TIMESTAMPTZ,
    p_ends_at               TIMESTAMPTZ,
    p_branch_ids            UUID[] DEFAULT NULL,
    p_min_subtotal_tzs      INTEGER DEFAULT 0,
    p_discount_percent      INTEGER DEFAULT NULL,
    p_discount_fixed_tzs    INTEGER DEFAULT NULL,
    p_max_discount_tzs      INTEGER DEFAULT NULL,
    p_menu_item_id          VARCHAR(80) DEFAULT NULL,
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
    v_actor UUID;
    v_active_cnt INTEGER := 0;
    v_bad_branch_cnt INTEGER := 0;
    v_dish RECORD;
    v_audience VARCHAR(30) := 'ALL';
    v_clean_code VARCHAR(40) := NULLIF(upper(trim(COALESCE(p_code, ''))), '');
    v_promo_id UUID;
BEGIN
    v_actor := public._require_restaurant_offer_manager(p_restaurant_id);

    IF p_kind NOT IN ('SPEND_X_SAVE_Y', 'FREE_DELIVERY', 'DISH_DEAL', 'FIRST_ORDER_AT_RESTAURANT') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_PROMO_KIND: Restaurant offers cannot use kind %.', p_kind;
    END IF;

    IF p_discount_percent IS NOT NULL AND (p_discount_percent < 1 OR p_discount_percent > 50) THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_DISCOUNT_PERCENT: Discount percent must be between 1 and 50.';
    END IF;

    IF p_branch_ids IS NOT NULL AND cardinality(p_branch_ids) > 0 THEN
        SELECT COUNT(*) INTO v_bad_branch_cnt
        FROM unnest(p_branch_ids) AS bid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            WHERE rb.id = bid AND rb.restaurant_id = p_restaurant_id
        );
        IF v_bad_branch_cnt > 0 THEN
            RAISE EXCEPTION '400 Bad Request: INVALID_BRANCH: One or more branch_ids do not belong to restaurant %.', p_restaurant_id;
        END IF;
    END IF;

    IF COALESCE(p_status, 'ACTIVE') = 'ACTIVE' THEN
        SELECT COUNT(*)::INTEGER INTO v_active_cnt
        FROM public.promotions
        WHERE restaurant_id = p_restaurant_id
          AND owner_type = 'RESTAURANT'
          AND status = 'ACTIVE';
        IF v_active_cnt >= 5 THEN
            RAISE EXCEPTION '409 Conflict: MAX_ACTIVE_PROMOS_REACHED: Maximum 5 active offers allowed per restaurant.';
        END IF;
    END IF;

    IF p_kind = 'DISH_DEAL' THEN
        IF p_menu_item_id IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: MENU_ITEM_REQUIRED: Dish deal requires a menu_item_id.';
        END IF;
        SELECT id, restaurant_id, is_available, is_archived
        INTO v_dish
        FROM public.menu_items
        WHERE id = p_menu_item_id AND restaurant_id = p_restaurant_id;
        IF NOT FOUND OR v_dish.is_available IS DISTINCT FROM TRUE OR COALESCE(v_dish.is_archived, FALSE) = TRUE THEN
            RAISE EXCEPTION '400 Bad Request: DISH_UNAVAILABLE: Dish % must be available and belong to this restaurant.', p_menu_item_id;
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.menu_item_price_history h
            WHERE h.menu_item_id = p_menu_item_id
              AND h.new_price_tzs > h.old_price_tzs
              AND h.changed_at >= (p_starts_at - INTERVAL '14 days')
              AND h.changed_at <= clock_timestamp()
        ) THEN
            RAISE EXCEPTION '409 Conflict: PROMO_PRICE_RECENTLY_RAISED: Cannot create a dish deal because the dish price increased within the last 14 days.';
        END IF;
    END IF;

    IF p_kind = 'FIRST_ORDER_AT_RESTAURANT' THEN
        v_audience := 'NEW_TO_RESTAURANT';
    END IF;

    INSERT INTO public.promotions (
        owner_type, restaurant_id, branch_ids, kind, audience,
        min_subtotal_tzs, discount_percent, discount_fixed_tzs, max_discount_tzs,
        menu_item_id, restaurant_share_pct, platform_share_pct,
        budget_tzs, per_customer_limit, daypart_start, daypart_end,
        starts_at, ends_at, status, code, title_en, title_sw, created_by
    ) VALUES (
        'RESTAURANT', p_restaurant_id, NULLIF(p_branch_ids, '{}'::UUID[]), p_kind, v_audience,
        COALESCE(p_min_subtotal_tzs, 0), p_discount_percent, p_discount_fixed_tzs, p_max_discount_tzs,
        p_menu_item_id, 100, 0,
        p_budget_tzs, COALESCE(p_per_customer_limit, 1), p_daypart_start, p_daypart_end,
        p_starts_at, p_ends_at, COALESCE(p_status, 'ACTIVE'), v_clean_code, p_title_en, p_title_sw, v_actor
    )
    RETURNING id INTO v_promo_id;

    RETURN jsonb_build_object('success', TRUE, 'promotion_id', v_promo_id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_restaurant_promotion_secure(VARCHAR, VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, UUID[], INTEGER, INTEGER, INTEGER, INTEGER, VARCHAR, BIGINT, INTEGER, TIME, TIME, VARCHAR, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_restaurant_promotion_secure(VARCHAR, VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, UUID[], INTEGER, INTEGER, INTEGER, INTEGER, VARCHAR, BIGINT, INTEGER, TIME, TIME, VARCHAR, VARCHAR, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_restaurant_promotion_status_secure(
    p_promotion_id UUID,
    p_status       VARCHAR(20)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_promo RECORD;
    v_active_cnt INTEGER := 0;
BEGIN
    SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id FOR UPDATE;
    IF NOT FOUND OR v_promo.owner_type <> 'RESTAURANT' OR v_promo.restaurant_id IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant promotion % not found.', p_promotion_id;
    END IF;

    PERFORM public._require_restaurant_offer_manager(v_promo.restaurant_id);

    IF p_status NOT IN ('ACTIVE', 'PAUSED', 'ENDED') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_STATUS: Status must be ACTIVE, PAUSED, or ENDED.';
    END IF;

    IF p_status = 'ACTIVE' AND v_promo.status <> 'ACTIVE' THEN
        SELECT COUNT(*)::INTEGER INTO v_active_cnt
        FROM public.promotions
        WHERE restaurant_id = v_promo.restaurant_id
          AND owner_type = 'RESTAURANT'
          AND status = 'ACTIVE'
          AND id <> p_promotion_id;
        IF v_active_cnt >= 5 THEN
            RAISE EXCEPTION '409 Conflict: MAX_ACTIVE_PROMOS_REACHED: Maximum 5 active offers allowed per restaurant.';
        END IF;
    END IF;

    UPDATE public.promotions
    SET status = p_status, updated_at = clock_timestamp()
    WHERE id = p_promotion_id;

    RETURN jsonb_build_object('success', TRUE, 'promotion_id', p_promotion_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.update_restaurant_promotion_status_secure(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_restaurant_promotion_status_secure(UUID, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_restaurant_promotions_secure(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_res JSONB := '[]'::jsonb;
BEGIN
    PERFORM public._require_restaurant_offer_manager(p_restaurant_id);

    WITH promo_stats AS (
        SELECT
            pr.promotion_id,
            COUNT(*) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum)::INTEGER AS orders_count,
            COALESCE(SUM(o.subtotal_tzs) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum), 0)::BIGINT AS sales_tzs,
            COALESCE(SUM(pr.restaurant_funded_tzs) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum), 0)::BIGINT AS discount_cost_tzs,
            COUNT(DISTINCT o.user_id) FILTER (
                WHERE o.status = 'COMPLETED'::public.order_status_enum
                  AND NOT EXISTS (
                      SELECT 1 FROM public.orders prev
                      WHERE prev.user_id = o.user_id
                        AND prev.restaurant_id = o.restaurant_id
                        AND prev.status <> 'CANCELLED'::public.order_status_enum
                        AND prev.created_at < o.created_at
                  )
            )::INTEGER AS new_customers_count
        FROM public.promotion_redemptions pr
        JOIN public.orders o ON o.id = pr.order_id
        WHERE pr.status = 'APPLIED'
          AND o.restaurant_id = p_restaurant_id
        GROUP BY pr.promotion_id
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'kind', p.kind,
            'audience', p.audience,
            'min_subtotal_tzs', p.min_subtotal_tzs,
            'discount_percent', p.discount_percent,
            'discount_fixed_tzs', p.discount_fixed_tzs,
            'max_discount_tzs', p.max_discount_tzs,
            'menu_item_id', p.menu_item_id,
            'branch_ids', p.branch_ids,
            'restaurant_share_pct', p.restaurant_share_pct,
            'platform_share_pct', p.platform_share_pct,
            'budget_tzs', p.budget_tzs,
            'spent_tzs', p.spent_tzs,
            'per_customer_limit', p.per_customer_limit,
            'daypart_start', p.daypart_start,
            'daypart_end', p.daypart_end,
            'starts_at', p.starts_at,
            'ends_at', p.ends_at,
            'status', p.status,
            'code', p.code,
            'title_en', p.title_en,
            'title_sw', p.title_sw,
            'created_at', p.created_at,
            'results', jsonb_build_object(
                'orders_count', COALESCE(ps.orders_count, 0),
                'sales_tzs', COALESCE(ps.sales_tzs, 0),
                'discount_cost_tzs', COALESCE(ps.discount_cost_tzs, 0),
                'new_customers_count', COALESCE(ps.new_customers_count, 0),
                'cost_per_new_customer_tzs', CASE
                    WHEN COALESCE(ps.new_customers_count, 0) > 0
                    THEN ROUND(COALESCE(ps.discount_cost_tzs, 0)::NUMERIC / ps.new_customers_count)::BIGINT
                    ELSE NULL
                END,
                'sales_per_discount_tzs', CASE
                    WHEN COALESCE(ps.discount_cost_tzs, 0) > 0
                    THEN ROUND(COALESCE(ps.sales_tzs, 0)::NUMERIC / ps.discount_cost_tzs, 2)
                    ELSE NULL
                END
            )
        )
        ORDER BY p.created_at DESC
    ), '[]'::jsonb)
    INTO v_res
    FROM public.promotions p
    LEFT JOIN promo_stats ps ON ps.promotion_id = p.id
    WHERE p.restaurant_id = p_restaurant_id;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.list_restaurant_promotions_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_restaurant_promotions_secure(VARCHAR) TO authenticated, service_role;

-- 6. Admin promotion management RPCs (promotions.manage + AAL2)
CREATE OR REPLACE FUNCTION public.admin_list_promotions_secure()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_res JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_permission_aal2('promotions.manage');

    WITH promo_stats AS (
        SELECT
            pr.promotion_id,
            COUNT(*) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum)::INTEGER AS orders_count,
            COALESCE(SUM(o.subtotal_tzs) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum), 0)::BIGINT AS sales_tzs,
            COALESCE(SUM(pr.discount_tzs) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum), 0)::BIGINT AS discount_cost_tzs
        FROM public.promotion_redemptions pr
        JOIN public.orders o ON o.id = pr.order_id
        WHERE pr.status = 'APPLIED'
        GROUP BY pr.promotion_id
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'owner_type', p.owner_type,
            'restaurant_id', p.restaurant_id,
            'restaurant_name', r.name,
            'health_level', r.health_level,
            'kind', p.kind,
            'audience', p.audience,
            'min_subtotal_tzs', p.min_subtotal_tzs,
            'discount_percent', p.discount_percent,
            'discount_fixed_tzs', p.discount_fixed_tzs,
            'max_discount_tzs', p.max_discount_tzs,
            'restaurant_share_pct', p.restaurant_share_pct,
            'platform_share_pct', p.platform_share_pct,
            'budget_tzs', p.budget_tzs,
            'spent_tzs', p.spent_tzs,
            'per_customer_limit', p.per_customer_limit,
            'starts_at', p.starts_at,
            'ends_at', p.ends_at,
            'status', p.status,
            'code', p.code,
            'title_en', p.title_en,
            'title_sw', p.title_sw,
            'orders_count', COALESCE(ps.orders_count, 0),
            'sales_tzs', COALESCE(ps.sales_tzs, 0),
            'discount_cost_tzs', COALESCE(ps.discount_cost_tzs, 0)
        )
        ORDER BY p.created_at DESC
    ), '[]'::jsonb)
    INTO v_res
    FROM public.promotions p
    LEFT JOIN public.restaurants r ON r.id = p.restaurant_id
    LEFT JOIN promo_stats ps ON ps.promotion_id = p.id;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_promotions_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_promotions_secure() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_pause_promotion_secure(
    p_promotion_id UUID,
    p_reason       TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_promo RECORD;
    v_rest RECORD;
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('promotions.manage');

    IF length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: REASON_REQUIRED: A reason (3+ chars) is required.';
    END IF;

    SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Promotion % not found.', p_promotion_id;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), 'Admin') INTO v_actor_name
    FROM public.profiles WHERE id = v_actor;

    UPDATE public.promotions
    SET status = 'PAUSED', updated_at = v_now
    WHERE id = p_promotion_id;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        COALESCE(v_actor::TEXT, 'service_role'), v_actor_name,
        'ADMIN_PAUSE_PROMOTION', 'PROMOTION', p_promotion_id::TEXT,
        jsonb_build_object('reason', v_clean_reason, 'restaurant_id', v_promo.restaurant_id, 'kind', v_promo.kind),
        v_now
    );

    IF v_promo.restaurant_id IS NOT NULL THEN
        SELECT owner_id, name INTO v_rest FROM public.restaurants WHERE id = v_promo.restaurant_id;
        IF v_rest.owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category, title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data
            ) VALUES (
                v_rest.owner_id, 'PROMOTION_PAUSED_BY_ADMIN', 'SYSTEM'::public.notification_category_enum,
                'Your offer was paused by MloHub',
                'Ofa yako imesitishwa na MloHub',
                'Your offer was paused: ' || v_clean_reason,
                'Ofa yako imesitishwa: ' || v_clean_reason,
                v_promo.restaurant_id, 'OPEN_PORTAL_OFFERS',
                jsonb_build_object('promotion_id', p_promotion_id, 'reason', v_clean_reason)
            );
        END IF;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'promotion_id', p_promotion_id, 'status', 'PAUSED');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_pause_promotion_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_pause_promotion_secure(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_boost_promotion_secure(
    p_promotion_id       UUID,
    p_platform_share_pct INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_promo RECORD;
    v_health TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('promotions.manage');

    IF p_platform_share_pct IS NULL OR p_platform_share_pct < 1 OR p_platform_share_pct > 50 THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_BOOST_SHARE: platform_share_pct must be between 1 and 50.';
    END IF;

    SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id FOR UPDATE;
    IF NOT FOUND OR v_promo.restaurant_id IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant promotion % not found.', p_promotion_id;
    END IF;

    SELECT COALESCE(health_level, 'INSUFFICIENT_DATA') INTO v_health
    FROM public.restaurants WHERE id = v_promo.restaurant_id;

    IF v_health NOT IN ('GOOD', 'INSUFFICIENT_DATA') THEN
        RAISE EXCEPTION '409 Conflict: PROMO_BOOST_INELIGIBLE_HEALTH: Cannot co-fund offer for restaurant with health_level %.', v_health;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), 'Admin') INTO v_actor_name
    FROM public.profiles WHERE id = v_actor;

    UPDATE public.promotions
    SET platform_share_pct = p_platform_share_pct,
        restaurant_share_pct = 100 - p_platform_share_pct,
        updated_at = v_now
    WHERE id = p_promotion_id;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        COALESCE(v_actor::TEXT, 'service_role'), v_actor_name,
        'ADMIN_BOOST_PROMOTION', 'PROMOTION', p_promotion_id::TEXT,
        jsonb_build_object('platform_share_pct', p_platform_share_pct, 'restaurant_id', v_promo.restaurant_id),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'promotion_id', p_promotion_id,
        'platform_share_pct', p_platform_share_pct,
        'restaurant_share_pct', 100 - p_platform_share_pct
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_boost_promotion_secure(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_boost_promotion_secure(UUID, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_get_promo_budget_dashboard_secure()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_day_start TIMESTAMPTZ := (v_today::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_day_end TIMESTAMPTZ := ((v_today + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_month_start TIMESTAMPTZ := (date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_cap BIGINT := 0;
    v_spent_today BIGINT := 0;
    v_spent_month BIGINT := 0;
    v_top JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_permission_aal2('promotions.manage');

    SELECT COALESCE(promotion_daily_cap_tzs, 0) INTO v_cap
    FROM public.platform_financial_settings WHERE id = TRUE;

    SELECT
        COALESCE(SUM(pr.platform_funded_tzs) FILTER (WHERE pr.created_at >= v_day_start AND pr.created_at < v_day_end), 0)::BIGINT,
        COALESCE(SUM(pr.platform_funded_tzs) FILTER (WHERE pr.created_at >= v_month_start), 0)::BIGINT
    INTO v_spent_today, v_spent_month
    FROM public.promotion_redemptions pr
    WHERE pr.status = 'APPLIED';

    SELECT COALESCE(jsonb_agg(t ORDER BY t.sales_tzs DESC), '[]'::jsonb)
    INTO v_top
    FROM (
        SELECT
            p.id AS promotion_id,
            p.kind,
            p.code,
            p.owner_type,
            p.restaurant_id,
            COUNT(*)::INTEGER AS orders_count,
            COALESCE(SUM(o.subtotal_tzs), 0)::BIGINT AS sales_tzs,
            COALESCE(SUM(pr.discount_tzs), 0)::BIGINT AS discount_cost_tzs
        FROM public.promotion_redemptions pr
        JOIN public.promotions p ON p.id = pr.promotion_id
        JOIN public.orders o ON o.id = pr.order_id
        WHERE pr.status = 'APPLIED'
          AND o.status = 'COMPLETED'::public.order_status_enum
        GROUP BY p.id, p.kind, p.code, p.owner_type, p.restaurant_id
        ORDER BY sales_tzs DESC
        LIMIT 10
    ) t;

    RETURN jsonb_build_object(
        'daily_cap_tzs', v_cap,
        'spent_today_tzs', v_spent_today,
        'spent_month_tzs', v_spent_month,
        'top_offers', v_top
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_promo_budget_dashboard_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_promo_budget_dashboard_secure() TO authenticated, service_role;
