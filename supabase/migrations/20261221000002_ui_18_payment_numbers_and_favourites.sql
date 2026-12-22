-- =============================================================================
-- UI-18: Saved Payment Numbers, Favourite Dishes, and Safer Account Delete
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PART A: customer_payment_numbers & RPCs & auto-save trigger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_payment_numbers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    method public.payment_method_enum NOT NULL
        CHECK (method IN ('M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA')),
    msisdn VARCHAR(20) NOT NULL,
    label VARCHAR(40),
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (customer_id, method, msisdn)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_payment_numbers_one_default
    ON public.customer_payment_numbers(customer_id)
    WHERE is_default;

CREATE INDEX IF NOT EXISTS idx_customer_payment_numbers_customer
    ON public.customer_payment_numbers(customer_id, is_default DESC, last_used_at DESC NULLS LAST);

ALTER TABLE public.customer_payment_numbers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read own payment numbers" ON public.customer_payment_numbers;
CREATE POLICY "Customers read own payment numbers"
    ON public.customer_payment_numbers FOR SELECT
    TO authenticated
    USING (customer_id = auth.uid());

-- No direct INSERT, UPDATE, or DELETE policies for authenticated; all writes go through RPCs.

CREATE OR REPLACE FUNCTION public.normalize_tz_msisdn(p_raw TEXT)
RETURNS VARCHAR(20)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_digits TEXT := regexp_replace(COALESCE(p_raw, ''), '\D', '', 'g');
    v_local  TEXT;
BEGIN
    IF v_digits ~ '^255[67][0-9]{8}$' THEN
        v_local := substr(v_digits, 4);
    ELSIF v_digits ~ '^0[67][0-9]{8}$' THEN
        v_local := substr(v_digits, 2);
    ELSIF v_digits ~ '^[67][0-9]{8}$' THEN
        v_local := v_digits;
    ELSE
        RETURN NULL;
    END IF;
    RETURN ('+255' || v_local)::VARCHAR(20);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_my_payment_number(
    p_method public.payment_method_enum,
    p_msisdn TEXT,
    p_make_default BOOLEAN DEFAULT FALSE,
    p_label VARCHAR(40) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_norm VARCHAR(20);
    v_existing public.customer_payment_numbers%ROWTYPE;
    v_count INTEGER := 0;
    v_make_def BOOLEAN := COALESCE(p_make_default, FALSE);
    v_row public.customer_payment_numbers%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_method NOT IN ('M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_PAYMENT_METHOD';
    END IF;

    v_norm := public.normalize_tz_msisdn(p_msisdn);
    IF v_norm IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_MSISDN';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('paynum:' || v_uid::TEXT));

    SELECT * INTO v_existing
    FROM public.customer_payment_numbers
    WHERE customer_id = v_uid
      AND method = p_method
      AND msisdn = v_norm;

    IF FOUND THEN
        IF v_make_def AND NOT v_existing.is_default THEN
            UPDATE public.customer_payment_numbers
            SET is_default = FALSE
            WHERE customer_id = v_uid AND is_default = TRUE;

            UPDATE public.customer_payment_numbers
            SET is_default = TRUE,
                label = COALESCE(NULLIF(trim(COALESCE(p_label, '')), ''), label)
            WHERE id = v_existing.id
            RETURNING * INTO v_existing;
        END IF;

        RETURN jsonb_build_object(
            'id', v_existing.id,
            'method', v_existing.method,
            'msisdn', v_existing.msisdn,
            'masked', public.mask_phone_number(v_existing.msisdn),
            'label', v_existing.label,
            'is_default', v_existing.is_default,
            'last_used_at', v_existing.last_used_at,
            'created_at', v_existing.created_at
        );
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_count
    FROM public.customer_payment_numbers
    WHERE customer_id = v_uid;

    IF v_count >= 5 THEN
        RAISE EXCEPTION '400 Bad Request: PAYMENT_NUMBER_LIMIT';
    END IF;

    IF v_count = 0 THEN
        v_make_def := TRUE;
    END IF;

    IF v_make_def THEN
        UPDATE public.customer_payment_numbers
        SET is_default = FALSE
        WHERE customer_id = v_uid AND is_default = TRUE;
    END IF;

    INSERT INTO public.customer_payment_numbers (
        customer_id, method, msisdn, label, is_default
    ) VALUES (
        v_uid, p_method, v_norm, NULLIF(trim(COALESCE(p_label, '')), ''), v_make_def
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'method', v_row.method,
        'msisdn', v_row.msisdn,
        'masked', public.mask_phone_number(v_row.msisdn),
        'label', v_row.label,
        'is_default', v_row.is_default,
        'last_used_at', v_row.last_used_at,
        'created_at', v_row.created_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.add_my_payment_number(public.payment_method_enum, TEXT, BOOLEAN, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_my_payment_number(public.payment_method_enum, TEXT, BOOLEAN, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_default_payment_number(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_row public.customer_payment_numbers%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('paynum:' || v_uid::TEXT));

    SELECT * INTO v_row
    FROM public.customer_payment_numbers
    WHERE id = p_id AND customer_id = v_uid;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: PAYMENT_NUMBER_NOT_FOUND';
    END IF;

    UPDATE public.customer_payment_numbers
    SET is_default = FALSE
    WHERE customer_id = v_uid AND id <> p_id AND is_default = TRUE;

    UPDATE public.customer_payment_numbers
    SET is_default = TRUE
    WHERE id = p_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'method', v_row.method,
        'msisdn', v_row.msisdn,
        'masked', public.mask_phone_number(v_row.msisdn),
        'label', v_row.label,
        'is_default', v_row.is_default,
        'last_used_at', v_row.last_used_at,
        'created_at', v_row.created_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_default_payment_number(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_default_payment_number(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.remove_my_payment_number(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_row public.customer_payment_numbers%ROWTYPE;
    v_next_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('paynum:' || v_uid::TEXT));

    SELECT * INTO v_row
    FROM public.customer_payment_numbers
    WHERE id = p_id AND customer_id = v_uid;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: PAYMENT_NUMBER_NOT_FOUND';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.payments p
        WHERE p.user_id = v_uid
          AND p.status::TEXT IN ('PENDING', 'PROCESSING')
          AND public.normalize_tz_msisdn(p.phone_number) = v_row.msisdn
    ) THEN
        RAISE EXCEPTION '409 Conflict: PAYMENT_PENDING_ON_NUMBER';
    END IF;

    DELETE FROM public.customer_payment_numbers WHERE id = p_id;

    IF v_row.is_default THEN
        SELECT id INTO v_next_id
        FROM public.customer_payment_numbers
        WHERE customer_id = v_uid
        ORDER BY last_used_at DESC NULLS LAST, created_at DESC
        LIMIT 1;

        IF v_next_id IS NOT NULL THEN
            UPDATE public.customer_payment_numbers
            SET is_default = TRUE
            WHERE id = v_next_id;
        END IF;
    END IF;

    RETURN jsonb_build_object('removed', TRUE, 'id', p_id, 'promoted_default_id', v_next_id);
END;
$$;

REVOKE ALL ON FUNCTION public.remove_my_payment_number(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_my_payment_number(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_payment_numbers()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_items JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', c.id,
                'method', c.method,
                'msisdn', c.msisdn,
                'masked', public.mask_phone_number(c.msisdn),
                'label', c.label,
                'is_default', c.is_default,
                'last_used_at', c.last_used_at,
                'created_at', c.created_at
            )
            ORDER BY c.is_default DESC, c.last_used_at DESC NULLS LAST, c.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM public.customer_payment_numbers c
    WHERE c.customer_id = v_uid;

    RETURN v_items;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_payment_numbers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_payment_numbers() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_auto_save_payment_number_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_norm VARCHAR(20);
    v_count INTEGER := 0;
BEGIN
    IF NEW.status <> 'SUCCESS' OR OLD.status = 'SUCCESS' THEN
        RETURN NEW;
    END IF;
    IF NEW.user_id IS NULL OR NEW.order_id IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.payment_method NOT IN ('M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA') THEN
        RETURN NEW;
    END IF;

    BEGIN
        v_norm := public.normalize_tz_msisdn(NEW.phone_number);
        IF v_norm IS NULL THEN
            RETURN NEW;
        END IF;

        PERFORM pg_advisory_xact_lock(hashtext('paynum:' || NEW.user_id::TEXT));

        UPDATE public.customer_payment_numbers
        SET last_used_at = clock_timestamp()
        WHERE customer_id = NEW.user_id
          AND method = NEW.payment_method
          AND msisdn = v_norm;

        IF NOT FOUND THEN
            SELECT COUNT(*)::INTEGER INTO v_count
            FROM public.customer_payment_numbers
            WHERE customer_id = NEW.user_id;

            IF v_count < 5 THEN
                INSERT INTO public.customer_payment_numbers (
                    customer_id, method, msisdn, is_default, last_used_at
                ) VALUES (
                    NEW.user_id, NEW.payment_method, v_norm, (v_count = 0), clock_timestamp()
                )
                ON CONFLICT (customer_id, method, msisdn) DO UPDATE
                SET last_used_at = clock_timestamp();
            END IF;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Auto-save payment number skipped for payment %: %', NEW.id, SQLERRM;
    END;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_save_payment_number ON public.payments;
CREATE TRIGGER trg_auto_save_payment_number
    AFTER UPDATE OF status ON public.payments
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_auto_save_payment_number_fn();

-- -----------------------------------------------------------------------------
-- PART B: customer_favorite_dishes & 100-restaurant limit & get_my_favourites
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_favorite_dishes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    menu_item_id VARCHAR(80) NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (customer_id, menu_item_id)
);

CREATE INDEX IF NOT EXISTS idx_cust_fav_dishes_user
    ON public.customer_favorite_dishes(customer_id, created_at DESC);

ALTER TABLE public.customer_favorite_dishes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read own favourite dishes" ON public.customer_favorite_dishes;
CREATE POLICY "Customers read own favourite dishes"
    ON public.customer_favorite_dishes FOR SELECT
    TO authenticated
    USING (customer_id = auth.uid());

DROP POLICY IF EXISTS "Customers insert own favourite dishes" ON public.customer_favorite_dishes;
CREATE POLICY "Customers insert own favourite dishes"
    ON public.customer_favorite_dishes FOR INSERT
    TO authenticated
    WITH CHECK (customer_id = auth.uid());

DROP POLICY IF EXISTS "Customers delete own favourite dishes" ON public.customer_favorite_dishes;
CREATE POLICY "Customers delete own favourite dishes"
    ON public.customer_favorite_dishes FOR DELETE
    TO authenticated
    USING (customer_id = auth.uid());

CREATE OR REPLACE FUNCTION public.trg_limit_favourite_restaurants_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cnt INTEGER := 0;
BEGIN
    SELECT COUNT(*)::INTEGER INTO v_cnt
    FROM public.customer_favorite_restaurants
    WHERE customer_id = NEW.customer_id;

    IF v_cnt >= 100 THEN
        RAISE EXCEPTION '400 Bad Request: FAVOURITE_LIMIT';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_limit_favourite_restaurants ON public.customer_favorite_restaurants;
CREATE TRIGGER trg_limit_favourite_restaurants
    BEFORE INSERT ON public.customer_favorite_restaurants
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_limit_favourite_restaurants_fn();

CREATE OR REPLACE FUNCTION public.toggle_favourite_dish(p_menu_item_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_cnt INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    DELETE FROM public.customer_favorite_dishes
    WHERE customer_id = v_uid AND menu_item_id = p_menu_item_id;

    IF FOUND THEN
        RETURN jsonb_build_object('saved', FALSE, 'menu_item_id', p_menu_item_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.menu_items WHERE id = p_menu_item_id AND COALESCE(is_archived, FALSE) = FALSE
    ) THEN
        RAISE EXCEPTION '404 Not Found: MENU_ITEM_NOT_FOUND';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_cnt
    FROM public.customer_favorite_dishes
    WHERE customer_id = v_uid;

    IF v_cnt >= 200 THEN
        RAISE EXCEPTION '400 Bad Request: FAVOURITE_LIMIT';
    END IF;

    INSERT INTO public.customer_favorite_dishes (customer_id, menu_item_id)
    VALUES (v_uid, p_menu_item_id)
    ON CONFLICT (customer_id, menu_item_id) DO NOTHING;

    RETURN jsonb_build_object('saved', TRUE, 'menu_item_id', p_menu_item_id);
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_favourite_dish(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_favourite_dish(VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_favourites(
    p_lat DOUBLE PRECISION DEFAULT NULL,
    p_lng DOUBLE PRECISION DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dishes JSONB;
    v_restaurants JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', mi.id,
                'name_en', mi.name_en,
                'name_sw', mi.name_sw,
                'price_tzs', COALESCE(bmi.price_tzs, mi.price_tzs),
                'image_url', COALESCE(mi.photo_card_url, mi.photo_url),
                'is_available', (COALESCE(mi.is_available, TRUE) AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'IN_STOCK'),
                'is_sold_out_today', (COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'SOLD_OUT_TODAY'),
                'has_modifiers', EXISTS (
                    SELECT 1 FROM public.menu_item_modifier_groups mg WHERE mg.menu_item_id = mi.id
                ),
                'restaurant_id', r.id,
                'restaurant_name', r.name,
                'branch_id', rb.id,
                'open_now', COALESCE(public.is_branch_open_at(rb.id, v_now, 'DELIVERY'), FALSE),
                'next_open_at', CASE
                    WHEN COALESCE(public.is_branch_open_at(rb.id, v_now, 'DELIVERY'), FALSE) THEN NULL
                    ELSE public.get_branch_next_open_at(rb.id, v_now, 'DELIVERY')
                END,
                'is_busy', (rb.operational_mode = 'BUSY'),
                'eta_min', CASE
                    WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                    THEN (SELECT e.eta_min FROM public.mlohub_eta_window(
                        public.mlohub_branch_prep_minutes(rb.id, v_now),
                        CASE WHEN rb.operational_mode = 'BUSY' THEN COALESCE(rb.busy_delay_minutes, 10) ELSE 0 END,
                        GREATEST(5, LEAST(45, ROUND((6371.0 * acos(LEAST(1.0, GREATEST(-1.0,
                            cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                            + sin(radians(p_lat)) * sin(radians(rb.latitude))
                        )))) * 2.5)::INTEGER)),
                        'DELIVERY'
                    ) e LIMIT 1)
                    ELSE NULL
                END,
                'eta_max', CASE
                    WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                    THEN (SELECT e.eta_max FROM public.mlohub_eta_window(
                        public.mlohub_branch_prep_minutes(rb.id, v_now),
                        CASE WHEN rb.operational_mode = 'BUSY' THEN COALESCE(rb.busy_delay_minutes, 10) ELSE 0 END,
                        GREATEST(5, LEAST(45, ROUND((6371.0 * acos(LEAST(1.0, GREATEST(-1.0,
                            cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                            + sin(radians(p_lat)) * sin(radians(rb.latitude))
                        )))) * 2.5)::INTEGER)),
                        'DELIVERY'
                    ) e LIMIT 1)
                    ELSE NULL
                END,
                'saved_at', fd.created_at
            )
            ORDER BY fd.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_dishes
    FROM public.customer_favorite_dishes fd
    JOIN public.menu_items mi ON mi.id = fd.menu_item_id
    JOIN public.restaurants r ON r.id = mi.restaurant_id
    LEFT JOIN LATERAL (
        SELECT b.*
        FROM public.restaurant_branches b
        WHERE b.restaurant_id = r.id AND b.is_active = TRUE
        ORDER BY b.created_at ASC
        LIMIT 1
    ) rb ON TRUE
    LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = rb.id AND bmi.menu_item_id = mi.id
    WHERE fd.customer_id = v_uid
      AND COALESCE(mi.is_archived, FALSE) = FALSE
      AND r.is_active = TRUE
      AND r.is_published = TRUE;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', r.id,
                'name', r.name,
                'area', COALESCE(NULLIF(trim(rb.ward), ''), NULLIF(trim(rb.district), '')),
                'rating', (SELECT ROUND(AVG(rv.rating)::NUMERIC, 1) FROM public.reviews rv WHERE rv.restaurant_id = r.id),
                'review_count', (SELECT COUNT(*)::INTEGER FROM public.reviews rv WHERE rv.restaurant_id = r.id),
                'open_now', COALESCE(public.is_branch_open_at(rb.id, v_now, 'DELIVERY'), FALSE),
                'next_open_at', CASE
                    WHEN COALESCE(public.is_branch_open_at(rb.id, v_now, 'DELIVERY'), FALSE) THEN NULL
                    ELSE public.get_branch_next_open_at(rb.id, v_now, 'DELIVERY')
                END,
                'eta_min', CASE
                    WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                    THEN (SELECT e.eta_min FROM public.mlohub_eta_window(
                        public.mlohub_branch_prep_minutes(rb.id, v_now),
                        CASE WHEN rb.operational_mode = 'BUSY' THEN COALESCE(rb.busy_delay_minutes, 10) ELSE 0 END,
                        GREATEST(5, LEAST(45, ROUND((6371.0 * acos(LEAST(1.0, GREATEST(-1.0,
                            cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                            + sin(radians(p_lat)) * sin(radians(rb.latitude))
                        )))) * 2.5)::INTEGER)),
                        'DELIVERY'
                    ) e LIMIT 1)
                    ELSE NULL
                END,
                'eta_max', CASE
                    WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                    THEN (SELECT e.eta_max FROM public.mlohub_eta_window(
                        public.mlohub_branch_prep_minutes(rb.id, v_now),
                        CASE WHEN rb.operational_mode = 'BUSY' THEN COALESCE(rb.busy_delay_minutes, 10) ELSE 0 END,
                        GREATEST(5, LEAST(45, ROUND((6371.0 * acos(LEAST(1.0, GREATEST(-1.0,
                            cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                            + sin(radians(p_lat)) * sin(radians(rb.latitude))
                        )))) * 2.5)::INTEGER)),
                        'DELIVERY'
                    ) e LIMIT 1)
                    ELSE NULL
                END,
                'cover_photo', COALESCE(r.approved_storefront_url, r.cover_image_url),
                'saved_at', fr.created_at
            )
            ORDER BY fr.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_restaurants
    FROM public.customer_favorite_restaurants fr
    JOIN public.restaurants r ON r.id = fr.restaurant_id
    LEFT JOIN LATERAL (
        SELECT b.*
        FROM public.restaurant_branches b
        WHERE b.restaurant_id = r.id AND b.is_active = TRUE
        ORDER BY b.created_at ASC
        LIMIT 1
    ) rb ON TRUE
    LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = rb.id AND bmi.menu_item_id = mi.id
    WHERE fr.customer_id = v_uid
      AND r.is_active = TRUE
      AND r.is_published = TRUE;

    RETURN jsonb_build_object(
        'dishes', v_dishes,
        'restaurants', v_restaurants
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_favourites(DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_favourites(DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- PART C: Safer Account Delete (preview, blocking, scheduled refund completion)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public._finalize_account_anonymization_internal(p_uid UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_old_phone TEXT;
    v_anon_email TEXT;
    v_orders_kept INTEGER := 0;
BEGIN
    IF p_uid IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: User ID required.';
    END IF;

    SELECT phone INTO v_old_phone FROM public.profiles WHERE id = p_uid;
    v_anon_email := 'deleted_' || substr(replace(p_uid::TEXT, '-', ''), 1, 12) || '@anonymized.mlohub.local';

    PERFORM set_config('app.privacy_anonymize_bypass', '1', TRUE);

    UPDATE public.profiles
    SET full_name = 'Deleted User',
        email = v_anon_email,
        phone = NULL,
        location = NULL,
        delivery_address = NULL,
        neighborhood = NULL,
        company_or_group = NULL,
        avatar_url = NULL,
        status = 'DELETED',
        anonymized_at = v_now,
        updated_at = v_now
    WHERE id = p_uid;

    DELETE FROM public.customer_saved_addresses WHERE customer_id = p_uid;
    DELETE FROM public.customer_payment_numbers WHERE customer_id = p_uid;
    DELETE FROM public.customer_favorite_dishes WHERE customer_id = p_uid;
    DELETE FROM public.customer_favorite_restaurants WHERE customer_id = p_uid;
    DELETE FROM public.web_push_subscriptions WHERE user_id = p_uid;
    DELETE FROM public.push_device_tokens WHERE user_id = p_uid;
    DELETE FROM public.push_tokens WHERE user_id = p_uid;
    DELETE FROM public.push_devices WHERE user_id = p_uid;

    IF v_old_phone IS NOT NULL AND to_regclass('public.otp_verifications') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.otp_verifications WHERE phone = $1' USING v_old_phone;
    END IF;

    UPDATE public.orders
    SET delivery_address = CASE WHEN delivery_address IS NOT NULL THEN '[anonymized]' ELSE NULL END,
        special_instructions = NULL,
        customer_phone = NULL,
        updated_at = v_now
    WHERE user_id = p_uid;

    GET DIAGNOSTICS v_orders_kept = ROW_COUNT;

    UPDATE public.payments
    SET phone_number = 'REDACTED',
        updated_at = v_now
    WHERE user_id = p_uid;

    UPDATE public.support_tickets
    SET contact_info = NULL
    WHERE user_id = p_uid;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        p_uid::TEXT,
        'Self-Service User',
        'ACCOUNT_ANONYMIZED',
        'USER_ACCOUNT',
        p_uid::TEXT,
        jsonb_build_object('orders_retained_anonymized', v_orders_kept, 'anonymized_at', v_now),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'status', 'DELETED',
        'anonymized_at', v_now,
        'orders_retained', v_orders_kept
    );
END;
$$;

REVOKE ALL ON FUNCTION public._finalize_account_anonymization_internal(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._finalize_account_anonymization_internal(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.get_my_account_deletion_preview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_active_orders INTEGER := 0;
    v_pending_payments INTEGER := 0;
    v_refunds JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_active_orders
    FROM public.orders
    WHERE user_id = v_uid
      AND status NOT IN ('COMPLETED', 'CANCELLED');

    SELECT COUNT(*)::INTEGER INTO v_pending_payments
    FROM public.payments
    WHERE user_id = v_uid
      AND status::TEXT IN ('PENDING', 'PROCESSING');

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', rr.id,
                'amount_tzs', COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs),
                'method', p.payment_method,
                'masked_phone', public.mask_phone_number(p.phone_number),
                'status', rr.status
            )
            ORDER BY rr.requested_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_refunds
    FROM public.refund_requests rr
    LEFT JOIN public.payments p ON p.id = rr.payment_id
    WHERE rr.customer_user_id = v_uid
      AND rr.status IN ('REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROVIDER_PROCESSING', 'MANUAL_ACTION_REQUIRED');

    RETURN jsonb_build_object(
        'active_orders', v_active_orders,
        'pending_payments', v_pending_payments,
        'refunds_in_progress', v_refunds,
        'what_is_deleted', jsonb_build_array(
            'profile_details',
            'saved_addresses',
            'payment_numbers',
            'favourite_restaurants_and_dishes',
            'push_tokens',
            'otp_history'
        ),
        'what_is_kept', jsonb_build_array(
            'order_and_payment_ledger_anonymized',
            'reviews_anonymized'
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_account_deletion_preview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_account_deletion_preview() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_my_account_secure(
    p_confirmation TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_active_orders INTEGER := 0;
    v_pending_payments INTEGER := 0;
    v_open_refunds INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required to delete your account.';
    END IF;
    IF upper(trim(COALESCE(p_confirmation, ''))) <> 'DELETE' THEN
        RAISE EXCEPTION '400 Bad Request: Type DELETE to confirm account deletion.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_active_orders
    FROM public.orders
    WHERE user_id = v_uid
      AND status NOT IN ('COMPLETED', 'CANCELLED');

    IF v_active_orders > 0 THEN
        RAISE EXCEPTION '409 Conflict: ACCOUNT_HAS_ACTIVE_ORDER';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_pending_payments
    FROM public.payments
    WHERE user_id = v_uid
      AND status::TEXT IN ('PENDING', 'PROCESSING');

    IF v_pending_payments > 0 THEN
        RAISE EXCEPTION '409 Conflict: ACCOUNT_HAS_PENDING_PAYMENT';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_open_refunds
    FROM public.refund_requests
    WHERE customer_user_id = v_uid
      AND status IN ('REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROVIDER_PROCESSING', 'MANUAL_ACTION_REQUIRED');

    IF v_open_refunds > 0 THEN
        UPDATE public.profiles
        SET deletion_requested_at = COALESCE(deletion_requested_at, v_now),
            updated_at = v_now
        WHERE id = v_uid;

        RETURN jsonb_build_object(
            'success', TRUE,
            'status', 'SCHEDULED',
            'reason', 'REFUND_IN_PROGRESS',
            'deletion_requested_at', v_now
        );
    END IF;

    RETURN public._finalize_account_anonymization_internal(v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account_secure(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account_secure(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_finalize_scheduled_deletion_on_refund_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_req_at TIMESTAMPTZ;
    v_anonymized_at TIMESTAMPTZ;
    v_remaining INTEGER := 0;
BEGIN
    IF NEW.status NOT IN ('REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED', 'REJECTED') THEN
        RETURN NEW;
    END IF;

    SELECT deletion_requested_at, anonymized_at
    INTO v_req_at, v_anonymized_at
    FROM public.profiles
    WHERE id = NEW.customer_user_id;

    IF v_req_at IS NULL OR v_anonymized_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_remaining
    FROM public.refund_requests
    WHERE customer_user_id = NEW.customer_user_id
      AND status IN ('REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROVIDER_PROCESSING', 'MANUAL_ACTION_REQUIRED');

    IF v_remaining = 0 THEN
        PERFORM public._finalize_account_anonymization_internal(NEW.customer_user_id);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_finalize_scheduled_deletion_on_refund ON public.refund_requests;
CREATE TRIGGER trg_finalize_scheduled_deletion_on_refund
    AFTER UPDATE OF status ON public.refund_requests
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_finalize_scheduled_deletion_on_refund_fn();
