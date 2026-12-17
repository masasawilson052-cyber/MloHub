\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-1 SQL Test Pack: Promotions, Server-Only Pricing & Ledger Accounting
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   financial_entry_type_enum          : PAYMENT_COLLECTION, PLATFORM_COMMISSION, RESTAURANT_PAYABLE_CREDIT,
--                                        RESERVATION_DEPOSIT_HELD, RESERVATION_DEPOSIT_REVENUE, REFUND_REVERSAL,
--                                        DISPUTE_HOLD, DISPUTE_RELEASE, SETTLEMENT_PAYOUT, FINANCIAL_ADJUSTMENT,
--                                        CASH_COMMISSION_DUE, OPENING_BALANCE, CARRY_FORWARD, COMMISSION_SETTLEMENT,
--                                        VAT_COLLECTED, PROMOTION_RESTAURANT_FUNDED, PROMOTION_PLATFORM_FUNDED
--   refund_status_enum                 : REQUESTED, UNDER_REVIEW, APPROVED, PROVIDER_PROCESSING, REFUNDED,
--                                        PARTIALLY_REFUNDED, REJECTED, FAILED, CANCELLED, MANUAL_ACTION_REQUIRED
--   promotions.owner_type              : CHECK (owner_type IN ('PLATFORM','RESTAURANT'))
--   promotions.kind                    : CHECK (kind IN ('SPEND_X_SAVE_Y','FREE_DELIVERY','DISH_DEAL','FIRST_ORDER_AT_RESTAURANT','PLATFORM_VOUCHER'))
--   promotions.audience                : CHECK (audience IN ('ALL','NEW_TO_RESTAURANT','NEW_TO_PLATFORM','LAPSED_60D'))
--   promotions.status                  : CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED'))
--   promotion_redemptions.status       : CHECK (status IN ('APPLIED','REVERSED'))
-- ============================================================================

CREATE TEMP TABLE _p71_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_ops        UUID := '11111111-7100-7100-8500-000000000001';
    v_finance    UUID := '11111111-7100-7100-8500-000000000002';
    v_cust_a     UUID := '11111111-7100-7100-8500-000000000003';
    v_cust_b     UUID := '11111111-7100-7100-8500-000000000004';
    v_owner      UUID := '11111111-7100-7100-8500-000000000005';

    v_rest       VARCHAR(80) := 'rest_p71_main';
    v_branch     UUID := '22222222-7100-7100-8500-000000000001';
    v_item_1     VARCHAR(80) := 'item_p71_pilau';
    v_item_2     VARCHAR(80) := 'item_p71_chai';

    v_promo_id   UUID;
    v_prev       JSONB;
    v_ord        JSONB;
    v_ord_id     VARCHAR(80);
    v_pay_id     VARCHAR(80);
    v_ref_id     UUID;
    v_recon      JSONB;
    v_snap       RECORD;
    v_red_status TEXT;
    v_spent      BIGINT;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p71.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P71 Ops","phone":"+255712710001"}'::jsonb),
            (v_finance, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p71.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P71 Fin","phone":"+255712710002"}'::jsonb),
            (v_cust_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'custa@p71.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P71 CustA","phone":"+255712710099"}'::jsonb),
            (v_cust_b,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'custb@p71.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P71 CustB","phone":"+255712710088"}'::jsonb),
            (v_owner,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p71.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P71 Owner","phone":"+255712710005"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, last_payment_phone, is_phone_verified, role, roles, status)
        VALUES
            (v_ops,     'ops@p71.test',   'P71 Ops',   '+255712710001', NULL,             TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_finance, 'fin@p71.test',   'P71 Fin',   '+255712710002', NULL,             TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE'),
            (v_cust_a,  'custa@p71.test', 'P71 CustA', '+255712710099', '+255712710099',  TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust_b,  'custb@p71.test', 'P71 CustB', '+255712710088', '+255712710099',  TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,   'owner@p71.test', 'P71 Owner', '+255712710005', NULL,             TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            last_payment_phone = EXCLUDED.last_payment_phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
        VALUES (v_rest, 'P71 Test Kitchen', 'p71-test', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
        ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            cash_enabled, opening_hours, portal_heartbeat_at
        ) VALUES (
            v_branch, v_rest, 'P71 Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712710020', -6.7790, 39.2250,
            TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()
        ) ON CONFLICT (id) DO UPDATE SET cash_enabled = TRUE;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES
            (v_item_1, v_rest, 'P71 Pilau', 'Pilau P71', 10000, TRUE, FALSE),
            (v_item_2, v_rest, 'P71 Chai',  'Chai P71',   2500, TRUE, FALSE)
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
            minimum_order_value_tzs = 2000
        WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Spend-X-Save-Y below/above min, cap at max_discount, preview == create
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_min_subtotal_tzs => 8000,
            p_discount_percent => 50,
            p_max_discount_tzs => 3000,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0,
            p_per_customer_limit => 5,
            p_code => 'P71SAVE50'
        ))->>'promotion_id';
        RESET ROLE;

        -- Below minimum (2500 < 8000): PROMO_MIN_SUBTOTAL_NOT_MET, amount_missing_tzs = 5500, order still created with 0 discount
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_2, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g1_below',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P71SAVE50'
        );
        IF COALESCE((v_ord->>'discount_tzs')::INTEGER, -1) <> 0 THEN
            RAISE EXCEPTION 'Expected 0 discount below minimum, got %', v_ord;
        END IF;
        IF (v_ord->'promotion_warning'->>'code') <> '400 PROMO_MIN_SUBTOTAL_NOT_MET'
           OR (v_ord->'promotion_warning'->>'amount_missing_tzs')::INTEGER <> 5500 THEN
            RAISE EXCEPTION 'Expected PROMO_MIN_SUBTOTAL_NOT_MET missing 5500, got %', v_ord->'promotion_warning';
        END IF;

        -- Above minimum (10000 >= 8000): 50% of 10000 = 5000 capped at 3000; preview == create
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'p71save50'
        );
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g1_above',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'p71save50'
        );
        RESET ROLE;

        IF (v_prev->>'discount_tzs')::INTEGER <> 3000
           OR (v_prev->>'subtotal_tzs') <> (v_ord->>'subtotal_tzs')
           OR (v_prev->>'service_fee_tzs') <> (v_ord->>'service_fee_tzs')
           OR (v_prev->>'discount_tzs') <> (v_ord->>'discount_tzs')
           OR (v_prev->>'total_tzs') <> (v_ord->>'total_tzs') THEN
            RAISE EXCEPTION 'Preview != Create or cap wrong: prev=%, ord=%', v_prev, v_ord;
        END IF;

        -- Pause promo so it doesn't interfere with later groups
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.update_promotion_status_secure(v_promo_id, 'PAUSED');
        INSERT INTO _p71_results VALUES (1, 'Spend-X-Save-Y min, cap & preview == create', TRUE, 'discount=3000, missing=5500');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (1, 'Spend-X-Save-Y min, cap & preview == create', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: 50/50 co-funded split, commission base & mobile-money ledger/recon
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'PLATFORM',
            p_kind => 'PLATFORM_VOUCHER',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_percent => 20,
            p_restaurant_share_pct => 50,
            p_platform_share_pct => 50,
            p_per_customer_limit => 5,
            p_code => 'COFUND20'
        ))->>'promotion_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g2_cofund',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'COFUND20'
        );
        RESET ROLE;

        v_ord_id := v_ord->>'order_id';
        IF (v_ord->>'discount_tzs')::INTEGER <> 2000
           OR (v_ord->>'restaurant_funded_discount_tzs')::INTEGER <> 1000
           OR (v_ord->>'platform_funded_discount_tzs')::INTEGER <> 1000 THEN
            RAISE EXCEPTION 'Expected 2000 = 1000 + 1000, got %', v_ord;
        END IF;

        -- Capture payment as service_role
        v_pay_id := 'pay_p71_g2_' || substr(md5(random()::text), 1, 8);
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs,
            net_restaurant_payout_tzs, payment_method, method_code, payment_type,
            phone_number, merchant_reference, status
        ) VALUES (
            v_pay_id, v_ord_id, v_cust_a, v_rest, (v_ord->>'total_tzs')::BIGINT, 0,
            0, 'M_PESA', 'MPESA', 'ORDER_FULL',
            '+255712710099', 'REF-' || v_pay_id, 'PENDING'
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.finalize_payment_capture_rpc(
            p_payment_id => v_pay_id,
            p_provider_reference => 'GW-' || v_pay_id,
            p_gateway_reference => 'GW-' || v_pay_id,
            p_captured_amount_tzs => (v_ord->>'total_tzs')::BIGINT,
            p_idempotency_key => 'cap_' || v_pay_id
        );

        SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_ord_id;
        -- Takeaway = 500 bps; Commission base = 10000 - 1000 = 9000; 500 bps = 450; net payable = 10000 - 1000 - 450 = 8550
        IF v_snap.platform_commission_tzs <> 450 OR v_snap.restaurant_net_payable_tzs <> 8550 THEN
            RAISE EXCEPTION 'Expected comm=450, net=8550; got comm=%, net=%', v_snap.platform_commission_tzs, v_snap.restaurant_net_payable_tzs;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.financial_ledger_entries
        WHERE entity_id = v_ord_id AND entry_type IN ('PROMOTION_RESTAURANT_FUNDED', 'PROMOTION_PLATFORM_FUNDED');
        IF v_cnt <> 3 THEN
            RAISE EXCEPTION 'Expected 3 promotion ledger entries (1 rest + 2 plat), got %', v_cnt;
        END IF;

        v_recon := public._compute_daily_money_reconciliation((now() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
        RESET ROLE;

        IF COALESCE((v_recon->>'all_balanced')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Daily reconciliation unbalanced after discounted mobile-money order: %', v_recon;
        END IF;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.update_promotion_status_secure(v_promo_id, 'PAUSED');
        INSERT INTO _p71_results VALUES (2, '50/50 co-funded split, commission base & mobile-money recon=0', TRUE, 'comm=450, net=8550, recon=OK');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (2, '50/50 co-funded split, commission base & mobile-money recon=0', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Discounted cash order + cash confirmation + recon=0
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'PLATFORM',
            p_kind => 'PLATFORM_VOUCHER',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_percent => 20,
            p_restaurant_share_pct => 50,
            p_platform_share_pct => 50,
            p_per_customer_limit => 5,
            p_code => 'CASHCO20'
        ))->>'promotion_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g3_cash',
            p_payment_method => 'CASH'::public.payment_method_enum,
            p_promotion_code => 'CASHCO20'
        );
        RESET ROLE;

        v_ord_id := v_ord->>'order_id';
        SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_ord_id;
        IF v_snap.platform_commission_tzs <> 450 THEN
            RAISE EXCEPTION 'Expected cash comm=450 on 9000 base (Takeaway 500 bps), got %', v_snap.platform_commission_tzs;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.transition_restaurant_order(p_order_id => v_ord_id, p_next_status => 'PREPARING', p_actor_user_id => v_owner, p_estimated_prep_minutes => 10);
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_ord_id;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.transition_restaurant_order(p_order_id => v_ord_id, p_next_status => 'READY', p_actor_user_id => v_owner);
        PERFORM public.confirm_cash_received_secure(p_order_id => v_ord_id, p_amount_tzs => (v_ord->>'total_tzs')::BIGINT);
        RESET ROLE;

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        v_recon := public._compute_daily_money_reconciliation((now() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
        RESET ROLE;
        IF COALESCE((v_recon->>'all_balanced')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Daily reconciliation unbalanced after discounted cash order: %', v_recon;
        END IF;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.update_promotion_status_secure(v_promo_id, 'PAUSED');
        INSERT INTO _p71_results VALUES (3, 'Discounted cash order + confirm_cash + recon=0', TRUE, 'comm=450, recon=OK');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (3, 'Discounted cash order + confirm_cash + recon=0', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Full refund reverses redemption & restores customer's use
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 1500,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0,
            p_per_customer_limit => 1,
            p_code => 'ONCE1500'
        ))->>'promotion_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g4_first',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'ONCE1500'
        );
        v_ord_id := v_ord->>'order_id';

        -- Second attempt while APPLIED -> PROMO_ALREADY_USED
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'ONCE1500'
        );
        RESET ROLE;
        IF (v_prev->'promotion_warning'->>'code') <> '409 PROMO_ALREADY_USED' THEN
            RAISE EXCEPTION 'Expected 409 PROMO_ALREADY_USED on repeat, got %', v_prev->'promotion_warning';
        END IF;

        -- Capture + cancel + full refund
        v_pay_id := 'pay_p71_g4_' || substr(md5(random()::text), 1, 8);
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs,
            net_restaurant_payout_tzs, payment_method, method_code, payment_type,
            phone_number, merchant_reference, status
        ) VALUES (
            v_pay_id, v_ord_id, v_cust_a, v_rest, (v_ord->>'total_tzs')::BIGINT, 0,
            0, 'M_PESA', 'MPESA', 'ORDER_FULL', '+255712710099', 'REF-' || v_pay_id, 'PENDING'
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.finalize_payment_capture_rpc(
            p_payment_id => v_pay_id, p_provider_reference => 'GW-' || v_pay_id,
            p_gateway_reference => 'GW-' || v_pay_id,
            p_captured_amount_tzs => (v_ord->>'total_tzs')::BIGINT,
            p_idempotency_key => 'cap_' || v_pay_id
        );
        UPDATE public.orders SET status = 'CANCELLED', cancelled_at = now() WHERE id = v_ord_id;

        INSERT INTO public.refund_requests (
            order_id, payment_id, restaurant_id, customer_user_id, requested_by,
            requested_amount_tzs, approved_amount_tzs, reason_code, responsibility, status, idempotency_key
        ) VALUES (
            v_ord_id, v_pay_id, v_rest, v_cust_a, v_cust_a,
            (v_ord->>'total_tzs')::BIGINT, (v_ord->>'total_tzs')::BIGINT, 'CANCELLED', 'RESTAURANT', 'APPROVED', 'p71_g4_refund'
        ) RETURNING id INTO v_ref_id;

        PERFORM public.finalize_refund_provider_result(
            p_refund_request_id => v_ref_id,
            p_provider_refund_ref => 'REFUND-GW-P71-G4',
            p_status => 'REFUNDED'::public.refund_status_enum
        );
        RESET ROLE;

        SELECT status INTO v_red_status FROM public.promotion_redemptions WHERE order_id = v_ord_id;
        SELECT spent_tzs INTO v_spent FROM public.promotions WHERE id = v_promo_id;
        IF v_red_status <> 'REVERSED' OR v_spent <> 0 THEN
            RAISE EXCEPTION 'Expected REVERSED & spent=0, got status=%, spent=%', v_red_status, v_spent;
        END IF;

        -- Positive control: customer can now use ONCE1500 again
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'ONCE1500'
        );
        RESET ROLE;
        IF (v_prev->>'discount_tzs')::INTEGER <> 1500 THEN
            RAISE EXCEPTION 'Expected restored use discount=1500, got %', v_prev;
        END IF;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.update_promotion_status_secure(v_promo_id, 'PAUSED');
        INSERT INTO _p71_results VALUES (4, 'Full refund reverses redemption & restores customer use', TRUE, 'status=REVERSED, spent=0');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (4, 'Full refund reverses redemption & restores customer use', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Budget exhaustion & per_customer_limit by phone across two accounts
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 2000,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0,
            p_budget_tzs => 2000,
            p_per_customer_limit => 1,
            p_code => 'LAST2000'
        ))->>'promotion_id';
        RESET ROLE;

        -- Order 1 (cust_a): gets the last 2000 -> promo becomes ENDED
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g5_o1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'LAST2000'
        );
        RESET ROLE;
        IF (v_ord->>'discount_tzs')::INTEGER <> 2000 THEN
            RAISE EXCEPTION 'First order should get 2000, got %', v_ord;
        END IF;

        -- Order 2 (cust_b): budget exhausted -> 0 discount
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g5_o2',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'LAST2000'
        );
        RESET ROLE;
        IF (v_ord->>'discount_tzs')::INTEGER <> 0 THEN
            RAISE EXCEPTION 'Second order after budget exhaustion must get 0, got %', v_ord;
        END IF;

        -- Per-customer limit by phone across two accounts (cust_a & cust_b share last_payment_phone = +255712710099)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 1000,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0,
            p_per_customer_limit => 1,
            p_code => 'PHONE1'
        ))->>'promotion_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p71_g5_ph1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'PHONE1'
        );
        RESET ROLE;
        IF (v_ord->>'discount_tzs')::INTEGER <> 1000 THEN RAISE EXCEPTION 'cust_a should get PHONE1=1000'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'PHONE1'
        );
        RESET ROLE;
        IF (v_prev->'promotion_warning'->>'code') <> '409 PROMO_ALREADY_USED' THEN
            RAISE EXCEPTION 'Expected PROMO_ALREADY_USED via shared phone, got %', v_prev->'promotion_warning';
        END IF;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.update_promotion_status_secure(v_promo_id, 'PAUSED');
        INSERT INTO _p71_results VALUES (5, 'Budget exhaustion & per_customer_limit by phone across accounts', TRUE, 'All checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (5, 'Budget exhaustion & per_customer_limit by phone across accounts', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Kill switch off = no discount (positive control ON) & RBAC
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_id := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 1000,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0,
            p_per_customer_limit => 5,
            p_code => 'KILLSW1'
        ))->>'promotion_id';
        RESET ROLE;

        -- Kill switch OFF
        UPDATE public.platform_operational_settings SET promotions_enabled = FALSE WHERE id = TRUE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'KILLSW1'
        );
        RESET ROLE;
        IF (v_prev->>'discount_tzs')::INTEGER <> 0 THEN
            RAISE EXCEPTION 'Expected 0 discount when promotions_enabled=FALSE, got %', v_prev;
        END IF;

        -- Positive control: turn ON
        UPDATE public.platform_operational_settings SET promotions_enabled = TRUE WHERE id = TRUE;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_1, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'KILLSW1'
        );
        RESET ROLE;
        IF (v_prev->>'discount_tzs')::INTEGER <> 1000 THEN
            RAISE EXCEPTION 'Expected 1000 discount when promotions_enabled=TRUE, got %', v_prev;
        END IF;

        -- FINANCE (no promotions.manage) refused on create_promotion_secure
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_finance, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_promotion_secure(
                p_owner_type => 'PLATFORM',
                p_kind => 'PLATFORM_VOUCHER',
                p_starts_at => now(),
                p_ends_at => now() + INTERVAL '1 day',
                p_discount_fixed_tzs => 500
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'FINANCE should be refused create_promotion_secure'; END IF;

        INSERT INTO _p71_results VALUES (6, 'Kill switch OFF/ON & promotions.manage RBAC', TRUE, 'All checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p71_results VALUES (6, 'Kill switch OFF/ON & promotions.manage RBAC', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Print summary and fail transaction if any group failed
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p71_results ORDER BY grp LOOP
        RAISE NOTICE '% [%]: % — %',
            CASE WHEN v_rec.passed THEN 'PASS' ELSE 'FAIL' END,
            v_rec.grp,
            v_rec.name,
            COALESCE(v_rec.detail, '');
        IF NOT v_rec.passed THEN
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION '% P7-1 test group(s) failed', v_failed;
    END IF;
END $$;

ROLLBACK;
