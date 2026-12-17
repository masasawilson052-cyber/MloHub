\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-4 SQL Test Pack: Customer Referrals, Anti-Fraud, Vouchers & 48h Reward Job
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   refund_status_enum                 : REQUESTED, UNDER_REVIEW, APPROVED, PROVIDER_PROCESSING, REFUNDED,
--                                        PARTIALLY_REFUNDED, REJECTED, FAILED, CANCELLED, MANUAL_ACTION_REQUIRED
--   referrals.status                   : CHECK (status IN ('PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED'))
--   promotions.kind                    : CHECK (kind IN ('SPEND_X_SAVE_Y','FREE_DELIVERY','DISH_DEAL','FIRST_ORDER_AT_RESTAURANT','PLATFORM_VOUCHER'))
--   promotions.status                  : CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED'))
-- ============================================================================

CREATE TEMP TABLE _p74_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super      UUID := '11111111-7400-7400-8500-000000000001';
    v_support    UUID := '11111111-7400-7400-8500-000000000002';
    v_ref_u      UUID := '11111111-7400-7400-8500-000000000003';
    v_friend_ok  UUID := '11111111-7400-7400-8500-000000000004';
    v_friend_rf  UUID := '11111111-7400-7400-8500-000000000005';
    v_friend_dev UUID := '11111111-7400-7400-8500-000000000006';
    v_friend_ph  UUID := '11111111-7400-7400-8500-000000000007';
    v_friend_nv  UUID := '11111111-7400-7400-8500-000000000008';
    v_friend_11  UUID := '11111111-7400-7400-8500-000000000009';
    v_owner      UUID := '11111111-7400-7400-8500-000000000010';

    v_rest       VARCHAR(80) := 'rest_p74_main';
    v_branch     UUID := '22222222-7400-7400-8500-000000000001';
    v_item_1     VARCHAR(80) := 'item_p74_pilau';

    v_ref_code   VARCHAR(8);
    v_res        JSONB;
    v_ord        JSONB;
    v_ord_id     VARCHAR(80);
    v_job        JSONB;
    v_vcode      VARCHAR(40);
    v_prev       JSONB;
    v_status     TEXT;
    v_reason     TEXT;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
    v_dummy_u    UUID;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I, N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_super,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super@p74.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 Super","phone":"+255712740001"}'::jsonb),
            (v_support,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'support@p74.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 Support","phone":"+255712740002"}'::jsonb),
            (v_ref_u,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 Referrer","phone":"+255712740003"}'::jsonb),
            (v_friend_ok,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fok@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 FriendOK","phone":"+255712740004"}'::jsonb),
            (v_friend_rf,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frf@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 FriendRF","phone":"+255712740005"}'::jsonb),
            (v_friend_dev, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fdev@p74.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 FriendDEV","phone":"+255712740006"}'::jsonb),
            (v_friend_ph,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fph@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 FriendPH","phone":"+255712740007"}'::jsonb),
            (v_friend_nv,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fnv@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 FriendNV","phone":"+255712740008"}'::jsonb),
            (v_friend_11,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f11@p74.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 Friend11","phone":"+255712740009"}'::jsonb),
            (v_owner,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p74.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P74 Owner","phone":"+255712740010"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, last_payment_phone, is_phone_verified, role, roles, status)
        VALUES
            (v_super,      'super@p74.test',   'P74 Super',     '+255712740001', NULL,            TRUE,  'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE'),
            (v_support,    'support@p74.test', 'P74 Support',   '+255712740002', NULL,            TRUE,  'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE'),
            (v_ref_u,      'ref@p74.test',     'P74 Referrer',  '+255712740003', '+255712740003', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_ok,  'fok@p74.test',     'P74 FriendOK',  '+255712740004', '+255712740004', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_rf,  'frf@p74.test',     'P74 FriendRF',  '+255712740005', '+255712740005', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_dev, 'fdev@p74.test',    'P74 FriendDEV', '+255712740006', '+255712740006', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_ph,  'fph@p74.test',     'P74 FriendPH',  '+255712740007', '+255712740003', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_nv,  'fnv@p74.test',     'P74 FriendNV',  '+255712740008', NULL,            FALSE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_friend_11,  'f11@p74.test',     'P74 Friend11',  '+255712740009', '+255712740009', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,      'owner@p74.test',   'P74 Owner',     '+255712740010', NULL,            TRUE,  'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            last_payment_phone = EXCLUDED.last_payment_phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.push_devices (user_id, device_fingerprint, platform, is_active)
        VALUES
            (v_ref_u,      'fp_p74_shared_device', 'android', TRUE),
            (v_friend_dev, 'fp_p74_shared_device', 'android', TRUE)
        ON CONFLICT (user_id, device_fingerprint) DO NOTHING;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
        VALUES (v_rest, 'P74 Test Kitchen', 'p74-test', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
        ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            cash_enabled, opening_hours, portal_heartbeat_at
        ) VALUES (
            v_branch, v_rest, 'P74 Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712740020', -6.7790, 39.2250,
            TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()
        ) ON CONFLICT (id) DO UPDATE SET cash_enabled = TRUE;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item_1, v_rest, 'P74 Pilau', 'Pilau P74', 10000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.platform_operational_settings
        SET maintenance_mode = FALSE,
            orders_paused = FALSE,
            cash_enabled = TRUE,
            promotions_enabled = TRUE
        WHERE id = TRUE;

        UPDATE public.platform_financial_settings
        SET settlement_engine = 'V2',
            promotion_daily_cap_tzs = 500000,
            minimum_order_value_tzs = 2000,
            referral_friend_tzs = 2000,
            referral_referrer_tzs = 2000,
            referral_min_order_tzs = 8000
        WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Valid referral rewards once after COMPLETED + 48h; voucher single-use & non-transferable
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ref_u, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ref_code := public.get_or_create_my_referral_code_secure();
        RESET ROLE;

        IF length(v_ref_code) NOT BETWEEN 6 AND 8 OR v_ref_code ~ '[0O1I]' THEN
            RAISE EXCEPTION 'Invalid referral code format: %', v_ref_code;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_ok, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        RESET ROLE;

        IF COALESCE((v_res->>'ok')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected valid referral to succeed, got %', v_res;
        END IF;

        v_vcode := v_res->>'voucher_code';

        -- Non-transferable check: another user cannot use friend's voucher
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_11, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => v_vcode
        );
        RESET ROLE;
        IF COALESCE((v_prev->>'discount_tzs')::INTEGER, 0) <> 0 THEN
            RAISE EXCEPTION 'Expected non-transferable voucher to give 0 discount to other user, got %', v_prev;
        END IF;

        -- Positive control: friend redeems voucher on first order (10,000 >= 8,000 -> 2,000 off)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_ok, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p74_g1_ord1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => v_vcode
        );
        RESET ROLE;
        v_ord_id := v_ord->>'order_id';
        IF (v_ord->>'discount_tzs')::INTEGER <> 2000 THEN
            RAISE EXCEPTION 'Expected 2000 voucher discount on first order, got %', v_ord;
        END IF;

        -- Single-use check: second order with same voucher gets 0 discount + PROMO_ALREADY_USED
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_ok, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => v_vcode
        );
        RESET ROLE;
        IF COALESCE((v_prev->>'discount_tzs')::INTEGER, 0) <> 0 THEN
            RAISE EXCEPTION 'Expected single-use voucher to be exhausted on 2nd use, got %', v_prev;
        END IF;

        -- Walk order to COMPLETED (paid), < 48h -> QUALIFIED (not yet REWARDED)
        UPDATE public.orders SET payment_status = 'SUCCESS' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'READY' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = now() - INTERVAL '12 hours' WHERE id = v_ord_id;

        v_job := public.process_referral_rewards_job();
        SELECT status INTO v_status FROM public.referrals WHERE referred_user_id = v_friend_ok;
        IF v_status <> 'QUALIFIED' THEN
            RAISE EXCEPTION 'Expected QUALIFIED before 48h, got %', v_status;
        END IF;

        -- Advance completed_at past 48h -> REWARDED once
        UPDATE public.orders SET completed_at = now() - INTERVAL '49 hours' WHERE id = v_ord_id;
        v_job := public.process_referral_rewards_job();
        SELECT status INTO v_status FROM public.referrals WHERE referred_user_id = v_friend_ok;
        IF v_status <> 'REWARDED' OR (v_job->>'rewarded')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected REWARDED after 48h, got status=%, job=%', v_status, v_job;
        END IF;

        -- Idempotency: second run does not reward again
        v_job := public.process_referral_rewards_job();
        IF (v_job->>'rewarded')::INTEGER <> 0 THEN
            RAISE EXCEPTION 'Expected 0 rewards on 2nd job run, got %', v_job;
        END IF;

        INSERT INTO _p74_results VALUES (1, 'Valid referral rewards once after 48h; voucher single-use & non-transferable', TRUE, 'code=' || v_ref_code);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (1, 'Valid referral rewards once after 48h; voucher single-use & non-transferable', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Refund within 48h -> REJECTED
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_rf, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p74_g2_ord1',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;
        v_ord_id := v_ord->>'order_id';

        UPDATE public.orders SET payment_status = 'REFUNDED' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'READY' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = now() - INTERVAL '49 hours' WHERE id = v_ord_id;

        v_job := public.process_referral_rewards_job();
        SELECT status, reject_reason INTO v_status, v_reason FROM public.referrals WHERE referred_user_id = v_friend_rf;
        IF v_status <> 'REJECTED' OR v_reason <> 'ORDER_REFUNDED_WITHIN_48H' THEN
            RAISE EXCEPTION 'Expected REJECTED/ORDER_REFUNDED_WITHIN_48H, got %/%', v_status, v_reason;
        END IF;

        INSERT INTO _p74_results VALUES (2, 'Refund within 48h marks referral REJECTED', TRUE, v_reason);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (2, 'Refund within 48h marks referral REJECTED', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Fraud rules (same device, same payment phone, unverified phone) -> REJECTED with generic message
    -- ========================================================================
    BEGIN
        -- 3a. Same device
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_dev, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        RESET ROLE;
        IF COALESCE((v_res->>'ok')::BOOLEAN, TRUE) IS NOT FALSE OR (v_res->>'message') <> 'This invite can''t be used' THEN
            RAISE EXCEPTION 'Expected generic rejection message for same device, got %', v_res;
        END IF;
        SELECT status, reject_reason INTO v_status, v_reason FROM public.referrals WHERE referred_user_id = v_friend_dev;
        IF v_status <> 'REJECTED' OR v_reason <> 'MATCHING_DEVICE' THEN
            RAISE EXCEPTION 'Expected REJECTED/MATCHING_DEVICE, got %/%', v_status, v_reason;
        END IF;

        -- 3b. Same payment phone
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_ph, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        RESET ROLE;
        SELECT status, reject_reason INTO v_status, v_reason FROM public.referrals WHERE referred_user_id = v_friend_ph;
        IF v_status <> 'REJECTED' OR v_reason <> 'MATCHING_PAYMENT_PHONE' THEN
            RAISE EXCEPTION 'Expected REJECTED/MATCHING_PAYMENT_PHONE, got %/%', v_status, v_reason;
        END IF;

        -- 3c. Unverified phone
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_nv, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        RESET ROLE;
        SELECT status, reject_reason INTO v_status, v_reason FROM public.referrals WHERE referred_user_id = v_friend_nv;
        IF v_status <> 'REJECTED' OR v_reason <> 'PHONE_NOT_VERIFIED' THEN
            RAISE EXCEPTION 'Expected REJECTED/PHONE_NOT_VERIFIED, got %/%', v_status, v_reason;
        END IF;

        INSERT INTO _p74_results VALUES (3, 'Fraud rules (device, payment phone, unverified) record REJECTED & hide rule', TRUE, 'all 3 rejected silently');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (3, 'Fraud rules (device, payment phone, unverified) record REJECTED & hide rule', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: 11th reward in a calendar month (EAT) refused
    -- ========================================================================
    BEGIN
        FOR i IN 1..9 LOOP
            v_dummy_u := ('11111111-7400-7400-9900-00000000000' || i::TEXT)::UUID;
            INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
            VALUES (v_dummy_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd' || i || '@p74.test', 'x', now(), now(), now(), '{}'::jsonb, '{}'::jsonb)
            ON CONFLICT (id) DO NOTHING;

            INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
            VALUES (v_dummy_u, 'd' || i || '@p74.test', 'Dummy ' || i, '+25571274990' || i, TRUE, 'CUSTOMER', ARRAY['CUSTOMER'::public.user_role_enum], 'ACTIVE')
            ON CONFLICT (id) DO NOTHING;

            INSERT INTO public.referrals (referrer_user_id, referred_user_id, referral_code, status, rewarded_at)
            VALUES (v_ref_u, v_dummy_u, v_ref_code, 'REWARDED', clock_timestamp())
            ON CONFLICT (referred_user_id) DO NOTHING;
        END LOOP;

        -- Now v_ref_u has 10 REWARDED in this EAT month (1 from Group 1 + 9 above)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_11, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.apply_referral_code_secure(p_code => v_ref_code);
        RESET ROLE;

        SELECT status, reject_reason INTO v_status, v_reason FROM public.referrals WHERE referred_user_id = v_friend_11;
        IF v_status <> 'REJECTED' OR v_reason <> 'MONTHLY_LIMIT_REACHED' THEN
            RAISE EXCEPTION 'Expected REJECTED/MONTHLY_LIMIT_REACHED for 11th referral, got %/%', v_status, v_reason;
        END IF;

        INSERT INTO _p74_results VALUES (4, '11th reward in calendar month (EAT) refused', TRUE, v_reason);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (4, '11th reward in calendar month (EAT) refused', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Referral vouchers count toward platform daily cap
    -- ========================================================================
    BEGIN
        -- Group 1 already redeemed 2,000 TZS today; cap at 2,000 so next voucher hits PROMO_EXHAUSTED
        UPDATE public.platform_financial_settings SET promotion_daily_cap_tzs = 2000 WHERE id = TRUE;

        SELECT code INTO v_vcode
        FROM public.promotions
        WHERE assigned_user_id = v_ref_u AND status = 'ACTIVE'
        LIMIT 1;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ref_u, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => v_vcode
        );
        RESET ROLE;

        IF COALESCE((v_prev->>'discount_tzs')::INTEGER, -1) <> 0
           OR (v_prev->'promotion_warning'->>'code') <> '409 PROMO_EXHAUSTED' THEN
            RAISE EXCEPTION 'Expected 409 PROMO_EXHAUSTED when daily cap reached, got %', v_prev;
        END IF;

        INSERT INTO _p74_results VALUES (5, 'Referral vouchers count toward platform daily cap', TRUE, v_prev->'promotion_warning'->>'code');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (5, 'Referral vouchers count toward platform daily cap', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Admin RBAC (support.view list, settings.edit + audit) & RLS isolation
    -- ========================================================================
    BEGIN
        -- RLS: friend_ok cannot see friend_rf's referral row
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_friend_ok, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT COUNT(*) INTO v_cnt FROM public.referrals WHERE referred_user_id = v_friend_rf;
        RESET ROLE;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected RLS to hide other user referrals, got %', v_cnt;
        END IF;

        -- support.view with AAL2 can list referrals
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_list_referrals_secure(p_status => 'REJECTED');
        RESET ROLE;
        IF COALESCE((v_res->>'total')::INTEGER, 0) < 3 THEN
            RAISE EXCEPTION 'Expected >= 3 rejected referrals in admin list, got %', v_res;
        END IF;

        -- SUPPORT refused settings.edit
        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
            PERFORM public.admin_update_referral_settings_secure(p_friend_tzs => 3000, p_referrer_tzs => 3000, p_min_order_tzs => 10000);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN
                v_blocked := TRUE;
            END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN
            RAISE EXCEPTION 'Expected SUPPORT to be refused admin_update_referral_settings_secure';
        END IF;

        -- SUPER_ADMIN updates settings + writes audit_logs
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_update_referral_settings_secure(p_friend_tzs => 2500, p_referrer_tzs => 2500, p_min_order_tzs => 9000);
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM public.audit_logs
        WHERE action = 'UPDATE_REFERRAL_SETTINGS' AND target_id = 'platform_financial_settings';
        IF v_cnt < 1 THEN
            RAISE EXCEPTION 'Expected audit_logs entry for UPDATE_REFERRAL_SETTINGS';
        END IF;

        INSERT INTO _p74_results VALUES (6, 'Admin RBAC, settings audit & RLS isolation', TRUE, 'RLS=0, audit=' || v_cnt);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p74_results VALUES (6, 'Admin RBAC, settings audit & RLS isolation', FALSE, SQLERRM);
    END;

    -- Report
    FOR v_rec IN SELECT * FROM _p74_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'OK');
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'FAILED');
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P7-4 SQL test suite failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
