-- ============================================================================
-- P10-7 SQL Test Pack: Kitchen Trust, Median Prep ETA, Sponsored Slots,
--                      Merchant Self-Sign-Up RLS, and Growth Dashboard
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p107_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust        UUID := '11111111-1070-1070-1070-000000000001';
    v_owner       UUID := '11111111-1070-1070-1070-000000000002';
    v_admin       UUID := '11111111-1070-1070-1070-000000000003';

    v_rest_good   VARCHAR(80) := 'rest_p107_good';
    v_rest_low    VARCHAR(80) := 'rest_p107_low';
    v_branch_g    UUID := '22222222-1070-1070-1070-000000000001';
    v_branch_l    UUID := '22222222-1070-1070-1070-000000000002';

    v_res         JSONB;
    v_pending_id  VARCHAR(80);
    v_photo_id    UUID;
    v_cnt         INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p107.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P107 Cust","phone":"+255712107001"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p107.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P107 Owner","phone":"+255712107002"}'::jsonb),
        (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@p107.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P107 Admin","phone":"+255712107003"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'c1@p107.test',    'P107 Cust',  '+255712107001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p107.test', 'P107 Owner', '+255712107002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_admin, 'admin@p107.test', 'P107 Admin', '+255712107003', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, rating, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at)
    VALUES
        (v_rest_good, 'P107 Good Kitchen', 'p107-good', 'Swahili', 'Masaki', v_owner, 4.6, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days'),
        (v_rest_low,  'P107 Low Kitchen',  'p107-low',  'Swahili', 'Sinza',  v_owner, 3.4, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days')
    ON CONFLICT (id) DO UPDATE SET rating = EXCLUDED.rating, is_published = TRUE, is_active = TRUE, verification_status = 'VERIFIED';

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, status, is_active)
    VALUES
        (v_rest_good, v_owner, 'OWNER', 'ACTIVE', TRUE),
        (v_rest_low,  v_owner, 'OWNER', 'ACTIVE', TRUE)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES
        (v_branch_g, v_rest_good, 'P107 Good Main', 'Masaki', 'Msasani', 'Kinondoni', '+255712107020', -6.7540, 39.2830, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()),
        (v_branch_l, v_rest_low,  'P107 Low Main',  'Sinza',  'Sinza',   'Kinondoni', '+255712107021', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now())
    ON CONFLICT (id) DO NOTHING;

    -- Seed 3 orders on v_rest_good with prep times: 10m, 14m, 40m (median = 14m, NOT mean 21.3m)
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id, status, payment_status, payment_method,
        subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, dining_option,
        created_at, accepted_at, ready_at, completed_at, estimated_prep_minutes, is_test_order
    ) VALUES
        ('ord_p107_1', 'MLO-P107-01', v_cust, v_rest_good, v_branch_g, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', now() - INTERVAL '3 hours', now() - INTERVAL '170 minutes', now() - INTERVAL '160 minutes', now() - INTERVAL '145 minutes', 20, FALSE),
        ('ord_p107_2', 'MLO-P107-02', v_cust, v_rest_good, v_branch_g, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', now() - INTERVAL '2 hours', now() - INTERVAL '110 minutes', now() - INTERVAL '96 minutes',  now() - INTERVAL '80 minutes',  20, FALSE),
        ('ord_p107_3', 'MLO-P107-03', v_cust, v_rest_good, v_branch_g, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', now() - INTERVAL '1 hour',  now() - INTERVAL '50 minutes',  now() - INTERVAL '10 minutes',  now() - INTERVAL '2 minutes',   20, FALSE)
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: Sponsored slot refused for low-score restaurant, accepted for high-score restaurant
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        BEGIN
            PERFORM public.purchase_sponsored_slot_secure(v_rest_low, 'Sinza', CURRENT_DATE, 25000);
            RAISE EXCEPTION 'Expected low-score restaurant to be refused sponsored slot';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%SPONSORED_ELIGIBILITY_NOT_MET%' THEN
                RAISE EXCEPTION 'Unexpected sponsored refusal error: %', SQLERRM;
            END IF;
        END;

        v_res := public.purchase_sponsored_slot_secure(v_rest_good, 'Masaki', CURRENT_DATE, 25000);
        IF (v_res->>'label') <> 'Imedhaminiwa' THEN
            RAISE EXCEPTION 'Expected Imedhaminiwa label: %', v_res;
        END IF;

        IF jsonb_array_length(public.get_public_sponsored_slots('Masaki', 10)) > 2 THEN
            RAISE EXCEPTION 'Expected max 2 sponsored slots per screen';
        END IF;

        INSERT INTO _p107_results VALUES (1, 'Sponsored slot refused for low-score restaurant and capped at 2 per screen', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p107_results VALUES (1, 'Sponsored slot refused for low-score restaurant and capped at 2 per screen', FALSE, SQLERRM);
    END;

    -- Group 2: ETA uses 30-day median prep time (14 min) + travel (15 min) = 29 min
    BEGIN
        v_res := public.get_public_restaurant_prep_eta(v_rest_good, 15);
        IF (v_res->>'median_prep_minutes')::INTEGER <> 14 OR (v_res->>'eta_minutes')::INTEGER <> 29 THEN
            RAISE EXCEPTION 'Expected median_prep=14 and eta=29, got %', v_res;
        END IF;

        INSERT INTO _p107_results VALUES (2, 'ETA uses 30-day median prep time plus travel', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p107_results VALUES (2, 'ETA uses 30-day median prep time plus travel', FALSE, SQLERRM);
    END;

    -- Group 3: PENDING merchant self-sign-up restaurant is hidden from customers via RLS until APPROVED
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.submit_merchant_application_secure(
            'P107 Pending Bistro', 'Amina Juma', '+255712107099', 'Swahili', 'Kariakoo', 'Msimbazi St',
            '107-200-300', 'https://example.com/lic.jpg', 'https://example.com/id.jpg', -6.82, 39.27, '[]'::jsonb
        );
        v_pending_id := v_res->>'restaurant_id';

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        SET LOCAL ROLE authenticated;
        SELECT COUNT(*) INTO v_cnt FROM public.restaurants WHERE id = v_pending_id;
        RESET ROLE;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected PENDING restaurant to be hidden from customer RLS (count=%)', v_cnt;
        END IF;

        INSERT INTO _p107_results VALUES (3, 'PENDING restaurants hidden from customers by RLS', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p107_results VALUES (3, 'PENDING restaurants hidden from customers by RLS', FALSE, SQLERRM);
    END;

    -- Group 4: Jiko Letu photos (max 6), Tumetembelea visit badge & Growth Dashboard
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.submit_kitchen_photo_secure(v_rest_good, 'https://example.com/kitchen1.jpg', 'Clean grill', 'Jiko safi');
        v_photo_id := (v_res->>'photo_id')::UUID;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.admin_moderate_kitchen_photo_secure(v_photo_id, TRUE, NULL);
        PERFORM public.admin_record_kitchen_visit_secure(v_rest_good, now(), now());

        v_res := public.get_public_kitchen_trust(v_rest_good);
        IF (v_res->>'badge_label') <> 'Tumetembelea' OR jsonb_array_length(v_res->'photos') <> 1 THEN
            RAISE EXCEPTION 'Expected Tumetembelea badge and 1 approved photo: %', v_res;
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.get_restaurant_growth_dashboard_secure(v_rest_good, 30);
        IF (v_res->>'orders_count')::INTEGER < 3 OR (v_res->>'repeat_customers')::INTEGER < 1 OR jsonb_array_length(v_res->'tips_sw') = 0 THEN
            RAISE EXCEPTION 'Expected growth metrics and Swahili tips: %', v_res;
        END IF;

        INSERT INTO _p107_results VALUES (4, 'Jiko Letu badge/photos and restaurant growth dashboard work', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p107_results VALUES (4, 'Jiko Letu badge/photos and restaurant growth dashboard work', FALSE, SQLERRM);
    END;

    RAISE NOTICE '--- P10-7 SQL TEST RESULTS ---';
    -- Group 5: merchant signup — one open application per person; approval verifies but does not publish
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.submit_merchant_application_secure(
            'P107 Signup Kitchen', 'P107 Cust', '+255712107001', 'Swahili', 'Sinza', 'Sinza Mori',
            '123-456-789', 'https://example.test/licence.jpg', 'https://example.test/id.jpg', -6.779, 39.225, '[]'::jsonb
        );
        BEGIN
            PERFORM public.submit_merchant_application_secure(
                'P107 Signup Kitchen 2', 'P107 Cust', '+255712107001', 'Swahili', 'Sinza', 'Sinza Mori',
                '123-456-789', 'https://example.test/licence.jpg', 'https://example.test/id.jpg', -6.779, 39.225, '[]'::jsonb
            );
            RAISE EXCEPTION 'Second open application was accepted';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%APPLICATION_ALREADY_OPEN%' THEN RAISE; END IF;
        END;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.admin_review_merchant_application_secure((v_res->>'application_id')::VARCHAR, TRUE, TRUE, 'ok');

        IF EXISTS (SELECT 1 FROM public.restaurants WHERE id = v_res->>'restaurant_id' AND is_published) THEN
            RAISE EXCEPTION 'Approved application was published without the launch review';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = v_res->>'restaurant_id' AND user_id = v_cust AND role::TEXT = 'OWNER'
        ) THEN
            RAISE EXCEPTION 'Owner membership not created on approval';
        END IF;
        INSERT INTO _p107_results VALUES (5, 'Merchant signup: one open application; approval verifies without publishing', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p107_results VALUES (5, 'Merchant signup: one open application; approval verifies without publishing', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p107_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '  [PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE '  [FAIL] Group %: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-7 SQL Test Pack failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
