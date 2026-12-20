-- ============================================================================
-- P10-6: Value Meals ("Mlo wa Bei Nafuu"), Office Lunch Group Orders,
--        and Company Accounts (Server-Enforced Caps, Shared Delivery, Billing)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Value Meals settings on platform_financial_settings & menu_items
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS value_meal_max_price_tzs INTEGER NOT NULL DEFAULT 6000
        CHECK (value_meal_max_price_tzs > 0),
    ADD COLUMN IF NOT EXISTS value_meal_commission_bps INTEGER NOT NULL DEFAULT 500
        CHECK (value_meal_commission_bps >= 0 AND value_meal_commission_bps <= 10000);

ALTER TABLE public.menu_items
    ADD COLUMN IF NOT EXISTS is_value_meal BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS value_meal_set_description_en TEXT,
    ADD COLUMN IF NOT EXISTS value_meal_set_description_sw TEXT;

CREATE INDEX IF NOT EXISTS idx_menu_items_value_meal
    ON public.menu_items(restaurant_id, is_value_meal, price_tzs)
    WHERE is_value_meal = TRUE;

CREATE OR REPLACE FUNCTION public.handle_value_meal_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cap_tzs INTEGER := 6000;
BEGIN
    IF COALESCE(NEW.is_value_meal, FALSE) THEN
        SELECT COALESCE(value_meal_max_price_tzs, 6000)
        INTO v_cap_tzs
        FROM public.platform_financial_settings
        WHERE id = TRUE;

        IF NEW.price_tzs > v_cap_tzs THEN
            RAISE EXCEPTION '400 VALUE_MEAL_PRICE_EXCEEDS_CAP: Value meal price % TZS exceeds cap of % TZS.', NEW.price_tzs, v_cap_tzs;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_value_meal_cap ON public.menu_items;
CREATE TRIGGER trg_enforce_value_meal_cap
    BEFORE INSERT OR UPDATE OF is_value_meal, price_tzs ON public.menu_items
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_value_meal_cap();

CREATE OR REPLACE FUNCTION public.set_menu_item_value_meal_secure(
    p_menu_item_id        VARCHAR(80),
    p_is_value_meal       BOOLEAN,
    p_set_description_en  TEXT DEFAULT NULL,
    p_set_description_sw  TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_item RECORD;
    v_cap_tzs INTEGER := 6000;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT id, restaurant_id, price_tzs
    INTO v_item
    FROM public.menu_items
    WHERE id = p_menu_item_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 MENU_ITEM_NOT_FOUND';
    END IF;

    IF NOT (
        public.is_restaurant_member(v_user_id, v_item.restaurant_id)
        OR public.is_admin(v_user_id)
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF COALESCE(p_is_value_meal, FALSE) THEN
        SELECT COALESCE(value_meal_max_price_tzs, 6000)
        INTO v_cap_tzs
        FROM public.platform_financial_settings
        WHERE id = TRUE;

        IF v_item.price_tzs > v_cap_tzs THEN
            RAISE EXCEPTION '400 VALUE_MEAL_PRICE_EXCEEDS_CAP: Value meal price % TZS exceeds cap of % TZS.', v_item.price_tzs, v_cap_tzs;
        END IF;
    END IF;

    UPDATE public.menu_items
    SET is_value_meal = COALESCE(p_is_value_meal, FALSE),
        value_meal_set_description_en = COALESCE(NULLIF(trim(p_set_description_en), ''), value_meal_set_description_en),
        value_meal_set_description_sw = COALESCE(NULLIF(trim(p_set_description_sw), ''), value_meal_set_description_sw),
        updated_at = clock_timestamp()
    WHERE id = p_menu_item_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'menu_item_id', p_menu_item_id,
        'is_value_meal', COALESCE(p_is_value_meal, FALSE),
        'value_meal_max_price_tzs', v_cap_tzs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_menu_item_value_meal_secure(VARCHAR, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_menu_item_value_meal_secure(VARCHAR, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_value_meals_lane(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_limit   INTEGER DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cap_tzs INTEGER := 6000;
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 12), 50));
    v_rows JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(value_meal_max_price_tzs, 6000)
    INTO v_cap_tzs
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    WITH branch_pool AS (
        SELECT
            rb.id AS branch_id,
            rb.restaurant_id,
            r.name AS restaurant_name,
            COALESCE(rb.area_label, r.area_label, r.location) AS area_label,
            r.cuisine,
            COALESCE(r.rating, 4.5)::DOUBLE PRECISION AS restaurant_rating,
            COALESCE(r.on_time_score, 90)::DOUBLE PRECISION AS on_time_score,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN (6371000 * acos(LEAST(1.0, GREATEST(-1.0,
                    cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                    + sin(radians(p_lat)) * sin(radians(rb.latitude))
                ))))::INTEGER
                ELSE NULL
            END AS distance_m
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        WHERE rb.is_active = TRUE
          AND r.is_published = TRUE
          AND COALESCE(r.is_archived, FALSE) = FALSE
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'menu_item_id', sub.id,
            'name_en', sub.item_name,
            'name_sw', COALESCE(NULLIF(sub.item_name_sw, ''), sub.item_name),
            'set_description_en', sub.value_meal_set_description_en,
            'set_description_sw', COALESCE(sub.value_meal_set_description_sw, sub.value_meal_set_description_en),
            'price_tzs', sub.price_tzs,
            'photo_url', sub.photo_url,
            'restaurant_id', sub.restaurant_id,
            'restaurant_name', sub.restaurant_name,
            'branch_id', sub.branch_id,
            'area_label', sub.area_label,
            'cuisine', sub.cuisine,
            'distance_m', sub.distance_m,
            'on_time_score', sub.on_time_score,
            'restaurant_rating', sub.restaurant_rating,
            'is_value_meal', TRUE
        )
        ORDER BY COALESCE(sub.distance_m, 999999999) ASC, sub.on_time_score DESC, sub.price_tzs ASC, sub.id ASC
    ), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT DISTINCT ON (mi.id)
            mi.id,
            mi.item_name,
            mi.item_name_sw,
            mi.value_meal_set_description_en,
            mi.value_meal_set_description_sw,
            mi.price_tzs,
            mi.photo_url,
            bp.restaurant_id,
            bp.restaurant_name,
            bp.branch_id,
            bp.area_label,
            bp.cuisine,
            bp.distance_m,
            bp.on_time_score,
            bp.restaurant_rating
        FROM public.menu_items mi
        JOIN branch_pool bp ON bp.restaurant_id = mi.restaurant_id
        WHERE mi.is_value_meal = TRUE
          AND mi.is_available = TRUE
          AND mi.price_tzs <= v_cap_tzs
        ORDER BY mi.id, COALESCE(bp.distance_m, 999999999) ASC
    ) sub
    LIMIT v_limit;

    RETURN jsonb_build_object(
        'max_price_tzs', v_cap_tzs,
        'items', v_rows
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_value_meals_lane(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INTEGER) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Company Accounts (companies, company_members, company_invoices)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.companies (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name               VARCHAR(160) NOT NULL,
    tin                VARCHAR(40) NOT NULL,
    billing_email      VARCHAR(160) NOT NULL,
    monthly_limit_tzs  BIGINT NOT NULL CHECK (monthly_limit_tzs > 0),
    status             VARCHAR(30) NOT NULL DEFAULT 'PENDING'
                           CHECK (status IN ('PENDING', 'APPROVED', 'SUSPENDED')),
    approved_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at        TIMESTAMPTZ,
    created_by         UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS public.company_members (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role        VARCHAR(30) NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')),
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (company_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.company_invoices (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id       UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    invoice_number   VARCHAR(60) UNIQUE NOT NULL,
    period_month     VARCHAR(7) NOT NULL,
    total_orders     INTEGER NOT NULL DEFAULT 0,
    total_amount_tzs BIGINT NOT NULL DEFAULT 0,
    status           VARCHAR(30) NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'PAID', 'OVERDUE')),
    issued_at        TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (company_id, period_month)
);

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS companies_select_member_or_admin ON public.companies;
CREATE POLICY companies_select_member_or_admin ON public.companies
    FOR SELECT TO authenticated
    USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = companies.id
              AND cm.user_id = auth.uid()
              AND cm.is_active = TRUE
        )
    );

DROP POLICY IF EXISTS company_members_select_own_or_admin ON public.company_members;
CREATE POLICY company_members_select_own_or_admin ON public.company_members
    FOR SELECT TO authenticated
    USING (
        user_id = auth.uid()
        OR public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = company_members.company_id
              AND cm.user_id = auth.uid()
              AND cm.role = 'ADMIN'
              AND cm.is_active = TRUE
        )
    );

DROP POLICY IF EXISTS company_invoices_select_member_or_admin ON public.company_invoices;
CREATE POLICY company_invoices_select_member_or_admin ON public.company_invoices
    FOR SELECT TO authenticated
    USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = company_invoices.company_id
              AND cm.user_id = auth.uid()
              AND cm.is_active = TRUE
        )
    );

CREATE OR REPLACE FUNCTION public.create_company_account_secure(
    p_name              VARCHAR(160),
    p_tin               VARCHAR(40),
    p_billing_email     VARCHAR(160),
    p_monthly_limit_tzs BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_company_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF length(trim(COALESCE(p_name, ''))) < 2 OR length(trim(COALESCE(p_tin, ''))) < 3 THEN
        RAISE EXCEPTION '400 INVALID_COMPANY_DETAILS';
    END IF;
    IF COALESCE(p_monthly_limit_tzs, 0) <= 0 THEN
        RAISE EXCEPTION '400 INVALID_MONTHLY_LIMIT';
    END IF;

    INSERT INTO public.companies (name, tin, billing_email, monthly_limit_tzs, status, created_by)
    VALUES (trim(p_name), trim(p_tin), trim(p_billing_email), p_monthly_limit_tzs, 'PENDING', v_user_id)
    RETURNING id INTO v_company_id;

    INSERT INTO public.company_members (company_id, user_id, role, is_active)
    VALUES (v_company_id, v_user_id, 'ADMIN', TRUE)
    ON CONFLICT (company_id, user_id) DO UPDATE SET role = 'ADMIN', is_active = TRUE;

    RETURN jsonb_build_object(
        'success', TRUE,
        'company_id', v_company_id,
        'status', 'PENDING'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_company_account_secure(VARCHAR, VARCHAR, VARCHAR, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_company_account_secure(VARCHAR, VARCHAR, VARCHAR, BIGINT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_approve_company_secure(
    p_company_id        UUID,
    p_approved          BOOLEAN DEFAULT TRUE,
    p_monthly_limit_tzs BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_status VARCHAR(30) := CASE WHEN COALESCE(p_approved, TRUE) THEN 'APPROVED' ELSE 'SUSPENDED' END;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (
        public.has_admin_permission(v_actor, 'finance.manage')
        OR public.has_admin_permission(v_actor, 'ops.manage')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Admin finance/ops permission required.';
    END IF;

    UPDATE public.companies
    SET status = v_status,
        monthly_limit_tzs = COALESCE(p_monthly_limit_tzs, monthly_limit_tzs),
        approved_by = CASE WHEN v_status = 'APPROVED' THEN v_actor ELSE approved_by END,
        approved_at = CASE WHEN v_status = 'APPROVED' THEN v_now ELSE approved_at END,
        updated_at = v_now
    WHERE id = p_company_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 COMPANY_NOT_FOUND';
    END IF;

    INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, details, created_at)
    VALUES (
        v_actor,
        CASE WHEN v_status = 'APPROVED' THEN 'COMPANY_APPROVED' ELSE 'COMPANY_SUSPENDED' END,
        'COMPANY',
        p_company_id::TEXT,
        jsonb_build_object('status', v_status, 'monthly_limit_tzs', p_monthly_limit_tzs),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'company_id', p_company_id,
        'status', v_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_company_secure(UUID, BOOLEAN, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_company_secure(UUID, BOOLEAN, BIGINT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.add_company_member_secure(
    p_company_id UUID,
    p_user_id    UUID,
    p_role       VARCHAR(30) DEFAULT 'MEMBER'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_role VARCHAR(30) := CASE WHEN upper(COALESCE(p_role, 'MEMBER')) = 'ADMIN' THEN 'ADMIN' ELSE 'MEMBER' END;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (
        public.is_admin(v_actor)
        OR EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = p_company_id
              AND cm.user_id = v_actor
              AND cm.role = 'ADMIN'
              AND cm.is_active = TRUE
        )
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Company admin required.';
    END IF;

    INSERT INTO public.company_members (company_id, user_id, role, is_active)
    VALUES (p_company_id, p_user_id, v_role, TRUE)
    ON CONFLICT (company_id, user_id) DO UPDATE SET role = v_role, is_active = TRUE;

    RETURN jsonb_build_object('success', TRUE, 'company_id', p_company_id, 'user_id', p_user_id, 'role', v_role);
END;
$$;

REVOKE ALL ON FUNCTION public.add_company_member_secure(UUID, UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_company_member_secure(UUID, UUID, VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Office Sites & Office Group Orders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.office_sites (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                  VARCHAR(160) NOT NULL,
    area_label            VARCHAR(160),
    address               TEXT NOT NULL,
    latitude              DOUBLE PRECISION NOT NULL,
    longitude             DOUBLE PRECISION NOT NULL,
    delivery_window_label VARCHAR(100) NOT NULL DEFAULT '12:30 - 13:30 EAT',
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_by            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS public.office_group_orders (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    office_site_id           UUID NOT NULL REFERENCES public.office_sites(id) ON DELETE CASCADE,
    restaurant_id            VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    branch_id                UUID NOT NULL REFERENCES public.restaurant_branches(id) ON DELETE CASCADE,
    title                    VARCHAR(160),
    cutoff_at                TIMESTAMPTZ NOT NULL,
    delivery_at              TIMESTAMPTZ NOT NULL,
    total_delivery_fee_tzs   INTEGER NOT NULL DEFAULT 0 CHECK (total_delivery_fee_tzs >= 0),
    status                   VARCHAR(30) NOT NULL DEFAULT 'OPEN'
                                 CHECK (status IN ('OPEN', 'LOCKED', 'DISPATCHED', 'COMPLETED', 'CANCELLED')),
    created_by               UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS office_group_order_id UUID REFERENCES public.office_group_orders(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_office_group_order_id
    ON public.orders(office_group_order_id) WHERE office_group_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_company_id
    ON public.orders(company_id) WHERE company_id IS NOT NULL;

ALTER TABLE public.office_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_group_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS office_sites_select_active ON public.office_sites;
CREATE POLICY office_sites_select_active ON public.office_sites
    FOR SELECT TO anon, authenticated
    USING (is_active = TRUE OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS office_sites_admin_all ON public.office_sites;
CREATE POLICY office_sites_admin_all ON public.office_sites
    FOR ALL TO authenticated
    USING (public.has_admin_permission(auth.uid(), 'ops.manage'))
    WITH CHECK (public.has_admin_permission(auth.uid(), 'ops.manage'));

DROP POLICY IF EXISTS office_group_orders_select_auth ON public.office_group_orders;
CREATE POLICY office_group_orders_select_auth ON public.office_group_orders
    FOR SELECT TO authenticated
    USING (TRUE);

CREATE OR REPLACE FUNCTION public.create_office_group_order_secure(
    p_office_site_id         UUID,
    p_branch_id              UUID,
    p_cutoff_at              TIMESTAMPTZ,
    p_delivery_at            TIMESTAMPTZ,
    p_total_delivery_fee_tzs INTEGER DEFAULT 3000,
    p_title                  VARCHAR(160) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_group_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF p_delivery_at <= p_cutoff_at THEN
        RAISE EXCEPTION '400 INVALID_OFFICE_WINDOW: Delivery time must be after cutoff.';
    END IF;

    SELECT restaurant_id INTO v_restaurant_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 BRANCH_NOT_FOUND';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.office_sites WHERE id = p_office_site_id AND is_active = TRUE) THEN
        RAISE EXCEPTION '404 OFFICE_SITE_NOT_FOUND';
    END IF;

    INSERT INTO public.office_group_orders (
        office_site_id, restaurant_id, branch_id, title,
        cutoff_at, delivery_at, total_delivery_fee_tzs, status, created_by
    ) VALUES (
        p_office_site_id, v_restaurant_id, p_branch_id, NULLIF(trim(COALESCE(p_title, '')), ''),
        p_cutoff_at, p_delivery_at, GREATEST(0, COALESCE(p_total_delivery_fee_tzs, 0)), 'OPEN', v_user_id
    ) RETURNING id INTO v_group_id;

    RETURN jsonb_build_object('success', TRUE, 'group_order_id', v_group_id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_office_group_order_secure(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_office_group_order_secure(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_office_group_summary_secure(
    p_group_order_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_g RECORD;
    v_member_count INTEGER := 0;
    v_per_member_fee INTEGER := 0;
    v_my_orders JSONB := '[]'::jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;

    SELECT
        ogo.*,
        os.name AS site_name,
        os.address AS site_address,
        os.delivery_window_label,
        r.name AS restaurant_name
    INTO v_g
    FROM public.office_group_orders ogo
    JOIN public.office_sites os ON os.id = ogo.office_site_id
    JOIN public.restaurants r ON r.id = ogo.restaurant_id
    WHERE ogo.id = p_group_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 OFFICE_GROUP_NOT_FOUND';
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO v_member_count
    FROM public.orders o
    WHERE o.office_group_order_id = p_group_order_id
      AND o.status <> 'CANCELLED'::public.order_status_enum;

    v_per_member_fee := CASE
        WHEN v_member_count > 0 THEN GREATEST(0, ROUND(v_g.total_delivery_fee_tzs::numeric / v_member_count))::INTEGER
        ELSE v_g.total_delivery_fee_tzs
    END;

    -- RLS-safe: only return the caller's own orders
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'order_id', o.id,
            'order_number', o.order_number,
            'status', o.status,
            'subtotal_tzs', o.subtotal_tzs,
            'delivery_fee_tzs', o.delivery_fee_tzs,
            'total_tzs', o.total_tzs,
            'created_at', o.created_at
        ) ORDER BY o.created_at DESC
    ), '[]'::jsonb)
    INTO v_my_orders
    FROM public.orders o
    WHERE o.office_group_order_id = p_group_order_id
      AND o.user_id = v_user_id;

    RETURN jsonb_build_object(
        'group_order_id', v_g.id,
        'site_name', v_g.site_name,
        'site_address', v_g.site_address,
        'delivery_window_label', v_g.delivery_window_label,
        'restaurant_id', v_g.restaurant_id,
        'restaurant_name', v_g.restaurant_name,
        'branch_id', v_g.branch_id,
        'title', v_g.title,
        'cutoff_at', v_g.cutoff_at,
        'delivery_at', v_g.delivery_at,
        'status', v_g.status,
        'member_count', v_member_count,
        'total_delivery_fee_tzs', v_g.total_delivery_fee_tzs,
        'per_member_delivery_fee_tzs', v_per_member_fee,
        'my_orders', v_my_orders
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_office_group_summary_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_office_group_summary_secure(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_restaurant_office_group_tickets_secure(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_tickets JSONB := '[]'::jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (
        public.is_restaurant_member(v_user_id, p_restaurant_id)
        OR public.is_admin(v_user_id)
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'group_order_id', g.id,
            'site_name', os.name,
            'site_address', os.address,
            'cutoff_at', g.cutoff_at,
            'delivery_at', g.delivery_at,
            'status', g.status,
            'member_orders_count', COALESCE(stats.orders_count, 0),
            'total_food_tzs', COALESCE(stats.total_food_tzs, 0),
            'total_delivery_fee_tzs', g.total_delivery_fee_tzs,
            'order_numbers', COALESCE(stats.order_numbers, '[]'::jsonb),
            'aggregated_items', COALESCE(items_agg.items, '[]'::jsonb)
        ) ORDER BY g.delivery_at ASC
    ), '[]'::jsonb)
    INTO v_tickets
    FROM public.office_group_orders g
    JOIN public.office_sites os ON os.id = g.office_site_id
    LEFT JOIN LATERAL (
        SELECT
            COUNT(*)::INTEGER AS orders_count,
            COALESCE(SUM(o.subtotal_tzs), 0)::BIGINT AS total_food_tzs,
            jsonb_agg(o.order_number ORDER BY o.created_at ASC) AS order_numbers
        FROM public.orders o
        WHERE o.office_group_order_id = g.id
          AND o.status <> 'CANCELLED'::public.order_status_enum
    ) stats ON TRUE
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(
            jsonb_build_object(
                'menu_item_id', agg.menu_item_id,
                'item_name', agg.item_name,
                'total_quantity', agg.total_qty
            ) ORDER BY agg.item_name ASC
        ) AS items
        FROM (
            SELECT
                oi.menu_item_id,
                MAX(COALESCE(oi.item_name_snapshot, oi.item_name)) AS item_name,
                SUM(oi.quantity)::INTEGER AS total_qty
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.office_group_order_id = g.id
              AND o.status <> 'CANCELLED'::public.order_status_enum
            GROUP BY oi.menu_item_id
        ) agg
    ) items_agg ON TRUE
    WHERE g.restaurant_id = p_restaurant_id
      AND COALESCE(stats.orders_count, 0) > 0;

    RETURN v_tickets;
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_office_group_tickets_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_office_group_tickets_secure(VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_company_statement_secure(
    p_company_id   UUID,
    p_period_month VARCHAR(7) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_company RECORD;
    v_period VARCHAR(7) := COALESCE(NULLIF(trim(COALESCE(p_period_month, '')), ''), to_char(clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM'));
    v_month_start TIMESTAMPTZ := (to_date(v_period || '-01', 'YYYY-MM-DD')::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_month_end TIMESTAMPTZ := ((to_date(v_period || '-01', 'YYYY-MM-DD') + INTERVAL '1 month')::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_total_orders INTEGER := 0;
    v_total_spent BIGINT := 0;
    v_orders JSONB := '[]'::jsonb;
    v_invoice_number VARCHAR(60);
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (
        public.is_admin(v_actor)
        OR EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = p_company_id
              AND cm.user_id = v_actor
              AND cm.is_active = TRUE
        )
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Company membership required.';
    END IF;

    SELECT * INTO v_company FROM public.companies WHERE id = p_company_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 COMPANY_NOT_FOUND';
    END IF;

    SELECT
        COUNT(*)::INTEGER,
        COALESCE(SUM(o.total_tzs), 0)::BIGINT,
        COALESCE(jsonb_agg(
            jsonb_build_object(
                'order_id', o.id,
                'order_number', o.order_number,
                'user_id', o.user_id,
                'total_tzs', o.total_tzs,
                'status', o.status,
                'created_at', o.created_at
            ) ORDER BY o.created_at DESC
        ), '[]'::jsonb)
    INTO v_total_orders, v_total_spent, v_orders
    FROM public.orders o
    WHERE o.company_id = p_company_id
      AND o.status <> 'CANCELLED'::public.order_status_enum
      AND o.created_at >= v_month_start
      AND o.created_at < v_month_end;

    v_invoice_number := 'INV-COMP-' || replace(v_period, '-', '') || '-' || upper(substr(replace(p_company_id::TEXT, '-', ''), 1, 6));

    INSERT INTO public.company_invoices (company_id, invoice_number, period_month, total_orders, total_amount_tzs)
    VALUES (p_company_id, v_invoice_number, v_period, v_total_orders, v_total_spent)
    ON CONFLICT (company_id, period_month) DO UPDATE
        SET total_orders = EXCLUDED.total_orders,
            total_amount_tzs = EXCLUDED.total_amount_tzs;

    RETURN jsonb_build_object(
        'company_id', v_company.id,
        'name', v_company.name,
        'tin', v_company.tin,
        'billing_email', v_company.billing_email,
        'status', v_company.status,
        'monthly_limit_tzs', v_company.monthly_limit_tzs,
        'period_month', v_period,
        'invoice_number', v_invoice_number,
        'total_orders', v_total_orders,
        'total_spent_tzs', v_total_spent,
        'remaining_limit_tzs', GREATEST(0, v_company.monthly_limit_tzs - v_total_spent),
        'orders', v_orders
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_company_statement_secure(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_company_statement_secure(UUID, VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Update create_order_secure (recreated from 20261217000013 + P10-6)
--    Adds p_office_group_order_id and p_company_id, drops old 11-arg overload.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER
);

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id              UUID,
    p_items                  JSONB,
    p_fulfillment_type       VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address       TEXT         DEFAULT NULL,
    p_special_instructions   TEXT         DEFAULT NULL,
    p_delivery_zone_id       UUID         DEFAULT NULL,
    p_delivery_quote_id      UUID         DEFAULT NULL,
    p_idempotency_key        VARCHAR(120) DEFAULT NULL,
    p_payment_method         public.payment_method_enum DEFAULT NULL,
    p_promotion_code         VARCHAR(40)  DEFAULT NULL,
    p_expected_total_tzs     INTEGER      DEFAULT NULL,
    p_office_group_order_id  UUID         DEFAULT NULL,
    p_company_id             UUID         DEFAULT NULL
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
    v_is_company BOOLEAN := (p_company_id IS NOT NULL OR p_payment_method = 'COMPANY_BILLING'::public.payment_method_enum);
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
    v_cap_tzs BIGINT := 0;
    v_today_plat_spent BIGINT := 0;
    v_comm_bps INTEGER := 800;
    v_value_meal_bps INTEGER := 500;
    v_all_value_meals BOOLEAN := FALSE;
    v_item_is_value_meal BOOLEAN := FALSE;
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
    v_group RECORD;
    v_group_existing_count INTEGER := 0;
    v_group_new_count INTEGER := 1;
    v_group_share_fee INTEGER := 0;
    v_company RECORD;
    v_month_start TIMESTAMPTZ;
    v_month_end TIMESTAMPTZ;
    v_company_month_spent BIGINT := 0;
    v_effective_payment_method public.payment_method_enum := p_payment_method;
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
            dining_option, payment_method, payment_status,
            office_group_order_id, company_id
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
                'payment_status', v_existing_order.payment_status,
                'office_group_order_id', v_existing_order.office_group_order_id,
                'company_id', v_existing_order.company_id
            );
        END IF;
    END IF;

    IF v_is_cash THEN
        PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;
    END IF;

    -- Office Group Order validation & lock
    IF p_office_group_order_id IS NOT NULL THEN
        SELECT * INTO v_group
        FROM public.office_group_orders
        WHERE id = p_office_group_order_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 OFFICE_GROUP_NOT_FOUND';
        END IF;
        IF v_group.status <> 'OPEN' OR v_now > v_group.cutoff_at THEN
            RAISE EXCEPTION '400 OFFICE_GROUP_CUTOFF_PASSED: Office group order cutoff has passed.';
        END IF;
        IF v_group.branch_id <> p_branch_id THEN
            RAISE EXCEPTION '400 OFFICE_GROUP_BRANCH_MISMATCH';
        END IF;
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

    -- Shared equal delivery fee for office group orders (computed on server)
    IF p_office_group_order_id IS NOT NULL THEN
        SELECT COUNT(*)::INTEGER
        INTO v_group_existing_count
        FROM public.orders o
        WHERE o.office_group_order_id = p_office_group_order_id
          AND o.status <> 'CANCELLED'::public.order_status_enum;

        v_group_new_count := v_group_existing_count + 1;
        v_group_share_fee := GREATEST(0, ROUND(v_group.total_delivery_fee_tzs::numeric / v_group_new_count))::INTEGER;

        v_total := GREATEST(0, v_total - v_delivery_fee + v_group_share_fee);
        v_delivery_fee := v_group_share_fee;

        -- Equalize existing active orders in this group
        UPDATE public.orders
        SET total_tzs = GREATEST(0, total_tzs - delivery_fee_tzs + v_group_share_fee),
            delivery_fee_tzs = v_group_share_fee,
            updated_at = v_now
        WHERE office_group_order_id = p_office_group_order_id
          AND status <> 'CANCELLED'::public.order_status_enum;
    END IF;

    IF p_expected_total_tzs IS NOT NULL AND v_total > p_expected_total_tzs THEN
        RAISE EXCEPTION '409 PRICE_CHANGED:%', v_total;
    END IF;

    -- Company billing validation, membership check & monthly limit enforcement
    IF v_is_company THEN
        IF p_company_id IS NULL THEN
            RAISE EXCEPTION '400 COMPANY_ID_REQUIRED';
        END IF;

        SELECT * INTO v_company
        FROM public.companies
        WHERE id = p_company_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 COMPANY_NOT_FOUND';
        END IF;
        IF v_company.status <> 'APPROVED' THEN
            RAISE EXCEPTION '403 COMPANY_NOT_APPROVED';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.company_members cm
            WHERE cm.company_id = p_company_id
              AND cm.user_id = v_user_id
              AND cm.is_active = TRUE
        ) THEN
            RAISE EXCEPTION '403 COMPANY_MEMBERSHIP_REQUIRED';
        END IF;

        v_month_start := date_trunc('month', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
        v_month_end := v_month_start + INTERVAL '1 month';

        SELECT COALESCE(SUM(o.total_tzs), 0)::BIGINT
        INTO v_company_month_spent
        FROM public.orders o
        WHERE o.company_id = p_company_id
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND o.created_at >= v_month_start
          AND o.created_at < v_month_end;

        IF (v_company_month_spent + v_total) > v_company.monthly_limit_tzs THEN
            RAISE EXCEPTION '403 COMPANY_MONTHLY_LIMIT_EXCEEDED: Monthly limit % TZS exceeded.', v_company.monthly_limit_tzs;
        END IF;

        v_effective_payment_method := 'COMPANY_BILLING'::public.payment_method_enum;
    END IF;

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
        estimated_prep_minutes, idempotency_key,
        office_group_order_id, company_id,
        created_at, updated_at
    ) VALUES (
        v_order_id, v_order_number, v_user_id, v_restaurant_id, p_branch_id,
        'PENDING',
        CASE
            WHEN v_is_company THEN 'SUCCESS'::public.payment_status_enum
            WHEN v_is_cash THEN 'PENDING_CASH'::public.payment_status_enum
            ELSE 'PENDING'::public.payment_status_enum
        END,
        v_effective_payment_method,
        CASE WHEN v_is_cash OR v_is_company THEN v_now + make_interval(mins => v_accept_timeout_minutes) ELSE NULL END,
        v_subtotal, v_service_fee, v_total, v_delivery_fee,
        v_discount_tzs, v_rest_disc, v_plat_disc, v_promo_id,
        p_fulfillment_type, p_delivery_address, p_special_instructions,
        CASE WHEN p_fulfillment_type = 'Delivery' THEN p_delivery_quote_id ELSE NULL END,
        v_quote_distance, v_quote_duration,
        v_quote_dest_lat, v_quote_dest_lng,
        v_prep_quote, v_clean_idem_key,
        p_office_group_order_id, p_company_id,
        v_now, v_now
    );

    IF v_promo_id IS NOT NULL AND v_discount_tzs > 0 THEN
        SELECT COALESCE(NULLIF(trim(last_payment_phone), ''), NULLIF(trim(phone), ''))
        INTO v_user_phone
        FROM public.profiles WHERE id = v_user_id;

        IF (v_pricing->>'promotion_kind') = 'LOYALTY_REWARD' THEN
            UPDATE public.customer_stamp_cards
            SET stamps_count = 0,
                reward_available = FALSE,
                rewards_redeemed_count = rewards_redeemed_count + 1,
                updated_at = v_now
            WHERE restaurant_id = v_restaurant_id
              AND user_id = v_user_id
              AND reward_available = TRUE;
        END IF;

        INSERT INTO public.promotion_redemptions (
            promotion_id, order_id, user_id, payer_phone,
            discount_tzs, restaurant_funded_tzs, platform_funded_tzs, status
        ) VALUES (
            v_promo_id, v_order_id, v_user_id, v_user_phone,
            v_discount_tzs, v_rest_disc, v_plat_disc, 'APPLIED'
        );
    END IF;

    IF p_fulfillment_type = 'Delivery' AND p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now, consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    v_all_value_meals := TRUE;
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT COALESCE(bmi.price_tzs, mi.price_tzs), COALESCE(bmi.item_name, mi.item_name), COALESCE(mi.is_value_meal, FALSE)
        INTO v_base_trusted_price, v_item_name, v_item_is_value_meal
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        IF NOT v_item_is_value_meal THEN
            v_all_value_meals := FALSE;
        END IF;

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

    IF v_is_cash OR v_is_company THEN
        SELECT bps, policy_id, reason
        INTO v_comm_bps, v_policy_id, v_comm_reason
        FROM public.resolve_commission_bps(v_restaurant_id, p_fulfillment_type, v_now);

        v_comm_bps := COALESCE(v_comm_bps, 800);
        v_comm_reason := COALESCE(v_comm_reason, 'DEFAULT');

        IF v_all_value_meals THEN
            SELECT COALESCE(value_meal_commission_bps, 500)
            INTO v_value_meal_bps
            FROM public.platform_financial_settings
            WHERE id = TRUE;
            IF v_value_meal_bps < v_comm_bps THEN
                v_comm_bps := v_value_meal_bps;
                v_comm_reason := 'VALUE_MEAL';
            END IF;
        END IF;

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
                'payment_method', v_effective_payment_method::TEXT,
                'total_tzs', v_total,
                'recipient_user_id', v_owner_id
            ),
            CASE WHEN v_is_company THEN 'company_order_created:' ELSE 'cash_order_created:' END || v_order_id,
            'HIGH'::public.notification_priority_enum,
            'TRANSACTIONAL'::public.communication_class_enum
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                order_id, restaurant_id, action_type, data
            ) VALUES (
                v_owner_id,
                CASE WHEN v_is_company THEN 'NEW_COMPANY_ORDER' ELSE 'NEW_CASH_ORDER' END,
                'ORDER',
                CASE WHEN v_is_company THEN 'New company order ' ELSE 'New cash order ' END || v_order_number,
                CASE WHEN v_is_company THEN 'Oda mpya ya kampuni ' ELSE 'Oda mpya ya taslimu ' END || v_order_number,
                'Order total TZS ' || v_total::TEXT || '. Manual acceptance required.',
                'Jumla ya oda TZS ' || v_total::TEXT || '. Inahitaji kukubaliwa.',
                v_order_id, v_restaurant_id, 'OPEN_ORDER',
                jsonb_build_object('order_id', v_order_id, 'payment_method', v_effective_payment_method::TEXT, 'total_tzs', v_total)
            );
        END IF;
    END IF;

    -- Short-lock atomic promotion budget & daily platform cap enforcement (last writes before RETURN)
    IF v_promo_id IS NOT NULL AND v_discount_tzs > 0 THEN
        UPDATE public.promotions
        SET spent_tzs = spent_tzs + v_discount_tzs,
            status = CASE
                WHEN budget_tzs IS NOT NULL AND (spent_tzs + v_discount_tzs) >= budget_tzs THEN 'ENDED'
                ELSE status
            END,
            updated_at = v_now
        WHERE id = v_promo_id
          AND status = 'ACTIVE'
          AND (budget_tzs IS NULL OR (spent_tzs + v_discount_tzs) <= budget_tzs);

        IF NOT FOUND THEN
            RAISE EXCEPTION '409 PRICE_CHANGED:%', (v_total + v_discount_tzs);
        END IF;

        IF v_plat_disc > 0 THEN
            SELECT COALESCE(promotion_daily_cap_tzs, 0)
            INTO v_cap_tzs
            FROM public.platform_financial_settings
            WHERE id = TRUE
            FOR UPDATE;

            SELECT COALESCE(SUM(pr.platform_funded_tzs), 0)::BIGINT
            INTO v_today_plat_spent
            FROM public.promotion_redemptions pr
            WHERE pr.status = 'APPLIED'
              AND pr.created_at >= date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam'
              AND pr.created_at < (date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '1 day';

            IF v_today_plat_spent > v_cap_tzs THEN
                RAISE EXCEPTION '409 PRICE_CHANGED:%', (v_total + v_discount_tzs);
            END IF;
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
        'payment_method', v_effective_payment_method,
        'payment_status', CASE
            WHEN v_is_company THEN 'SUCCESS'
            WHEN v_is_cash THEN 'PENDING_CASH'
            ELSE 'PENDING'
        END,
        'office_group_order_id', p_office_group_order_id,
        'company_id', p_company_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER, UUID, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER, UUID, UUID
) TO authenticated, service_role;
