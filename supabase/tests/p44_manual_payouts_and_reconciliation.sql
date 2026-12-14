\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P4-4 SQL Test Pack: Safe Manual Payouts, Unified Money-Out, 48h Hold & CSV Reconciliation
-- Uses proven-green fixture column sets, named arguments everywhere, and
-- per-group BEGIN ... EXCEPTION isolation so ALL 6 PASS/FAIL lines print in one run.
--
-- Authoritative Enum Reference (verified from schema migrations):
--   order_status_enum                    : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                  : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                  : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   merchant_settlement_status_enum      : DRAFT, CALCULATED, UNDER_REVIEW, PENDING_APPROVAL, APPROVED, PAYOUT_PENDING, PAID, FAILED, ON_HOLD, CANCELLED
--   merchant_payout_status_enum          : QUEUED, PENDING, PROCESSING, SUCCESS, FAILED, REVERSED, ON_HOLD, MANUAL_REVIEW
--   refund_status_enum                   : REQUESTED, UNDER_REVIEW, APPROVED, PROVIDER_PROCESSING, REFUNDED, PARTIALLY_REFUNDED, REJECTED, FAILED, CANCELLED, MANUAL_ACTION_REQUIRED
--   refund_responsibility_enum           : PLATFORM, RESTAURANT, CUSTOMER, PROVIDER, SHARED, UNDETERMINED
--   reconciliation_result_enum           : MATCHED, STATUS_MISMATCH, AMOUNT_MISMATCH, MISSING_INTERNAL, MISSING_PROVIDER, DUPLICATE, REVIEW_REQUIRED, IGNORED_UNRELATED
--   payout_destination_type_enum         : MOBILE_MONEY, BANK
--   destination_verification_status_enum : UNVERIFIED, PENDING_VERIFICATION, VERIFIED, REJECTED
--   user_role_enum                       : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN, SUPER_ADMIN
--   restaurant_member_role_enum          : OWNER, MANAGER, CHEF, STAFF
-- ============================================================================

CREATE TEMP TABLE _p44_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a   UUID := '11111111-4400-4400-8400-000000000001';
    v_owner_b   UUID := '11111111-4400-4400-8400-000000000002';
    v_admin_1   UUID := '11111111-4400-4400-8400-000000000006';
    v_admin_2   UUID := '11111111-4400-4400-8400-000000000007';
    v_cust      UUID := '11111111-4400-4400-8400-000000000008';

    v_rest_a    VARCHAR(80) := 'rest_p44_alpha';
    v_rest_b    VARCHAR(80) := 'rest_p44_beta';
    v_branch_a  UUID := '22222222-4400-4400-8400-000000000001';
    v_branch_b  UUID := '22222222-4400-4400-8400-000000000002';

    v_dest_a    UUID := '33333333-4400-4400-8400-000000000001';
    v_dest_b    UUID := '33333333-4400-4400-8400-000000000002';

    v_order_1   VARCHAR(80) := 'ord_p44_001';
    v_pay_1     VARCHAR(80) := 'pay_p44_001';
    v_settle_1  UUID := '44444444-4400-4400-8400-000000000001';
    v_settle_2  UUID := '44444444-4400-4400-8400-000000000002';
    v_settle_3  UUID := '44444444-4400-4400-8400-000000000003';
    v_refund_1  UUID := '55555555-4400-4400-8400-000000000001';

    v_batch_id  UUID;
    v_item_id   UUID;
    v_item_id2  UUID;
    v_res       JSONB;
    v_res2      JSONB;
    v_sw_id     UUID;
    v_blocked   BOOLEAN;
    v_cnt       INTEGER;
    v_unbal     INTEGER;
    v_rec       RECORD;
    v_failed    INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures
    -- ========================================================================
    BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_owner_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_a@p44.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P44 Owner A"}'::jsonb),
        (v_owner_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_b@p44.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P44 Owner B"}'::jsonb),
        (v_admin_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p44.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P44 Admin 1"}'::jsonb),
        (v_admin_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@p44.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P44 Admin 2"}'::jsonb),
        (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p44.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P44 Customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles)
    VALUES
        (v_owner_a, 'owner_a@p44.test', 'P44 Owner A',  '+255712440001', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_owner_b, 'owner_b@p44.test', 'P44 Owner B',  '+255712440002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_admin_1, 'admin1@p44.test',  'P44 Admin 1',  '+255712440006', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
        (v_admin_2, 'admin2@p44.test',  'P44 Admin 2',  '+255712440007', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
        (v_cust,    'cust@p44.test',    'P44 Customer', '+255712440008', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum])
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
    VALUES
        (v_rest_a, 'P44 Alpha Kitchen', 'p44-alpha-kitchen', 'Swahili', 'Sinza Mori, Dar es Salaam', v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days'),
        (v_rest_b, 'P44 Beta Grill',    'p44-beta-grill',    'Grill',   'Mikocheni, Dar es Salaam',  v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode)
    VALUES
        (v_branch_a, v_rest_a, 'Alpha Main', 'Sinza Mori', '+255712440010', NULL, TRUE, 'OPEN'),
        (v_branch_b, v_rest_b, 'Beta Main',  'Mikocheni',  '+255712440011', NULL, TRUE, 'OPEN')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES
        (v_rest_a, v_owner_a, 'OWNER', TRUE, ARRAY['ALL']),
        (v_rest_b, v_owner_b, 'OWNER', TRUE, ARRAY['ALL'])
    ON CONFLICT DO NOTHING;

    INSERT INTO public.platform_financial_settings (
        id, settlement_engine, min_payout_amount_tzs,
        payout_mode, selcom_payout_contract_verified, payouts_paused_for_reconciliation
    ) VALUES (TRUE, 'V2', 5000, 'MANUAL', FALSE, FALSE)
    ON CONFLICT (id) DO UPDATE SET
        settlement_engine = 'V2',
        min_payout_amount_tzs = 5000,
        payout_mode = 'MANUAL',
        selcom_payout_contract_verified = FALSE,
        payouts_paused_for_reconciliation = FALSE,
        payouts_paused_reason = NULL,
        payouts_paused_at = NULL;

    INSERT INTO public.platform_operational_settings (
        id, max_single_payout_tzs, max_daily_payout_tzs
    ) VALUES (TRUE, 2000000, 10000000)
    ON CONFLICT (id) DO UPDATE SET
        max_single_payout_tzs = 2000000,
        max_daily_payout_tzs  = 10000000;

    -- Destination A: already verified (LEGACY_REVIEW) and past 48h cooling period
    INSERT INTO public.merchant_payout_destinations (
        id, restaurant_id, destination_type, provider, masked_account_identifier, account_name,
        is_default, verification_status, verified_at, name_verification_method,
        changed_at, eligible_for_payout_at, created_by
    ) VALUES (
        v_dest_a, v_rest_a, 'MOBILE_MONEY', 'MPESA', '***001', 'Alpha Kitchen Ltd',
        TRUE, 'VERIFIED', now() - INTERVAL '10 days', 'LEGACY_REVIEW',
        now() - INTERVAL '5 days', now() - INTERVAL '3 days', v_owner_a
    );
    -- Ensure eligible_for_payout_at is in the past (bypassing insert trigger's GREATEST only via update for test fixture)
    UPDATE public.merchant_payout_destinations
    SET changed_at = now() - INTERVAL '5 days',
        eligible_for_payout_at = now() - INTERVAL '3 days'
    WHERE id = v_dest_a;

    -- Destination B: newly created (inside 48h hold, NOT name-verified)
    INSERT INTO public.merchant_payout_destinations (
        id, restaurant_id, destination_type, provider, masked_account_identifier, account_name,
        is_default, verification_status, verified_at, name_verification_method, created_by
    ) VALUES (
        v_dest_b, v_rest_b, 'MOBILE_MONEY', 'TIGO_PESA', '***002', 'Beta Grill Ltd',
        TRUE, 'PENDING_VERIFICATION', NULL, NULL, v_owner_b
    );

    -- Settlements for Alpha (v_settle_1 = 45,000, v_settle_2 = 25,000) and Beta (v_settle_3 = 30,000)
    INSERT INTO public.merchant_settlements (
        id, restaurant_id, period_start, period_end,
        gross_sales_tzs, platform_fees_tzs, refund_adjustments_tzs, dispute_adjustments_tzs, other_adjustments_tzs,
        net_payable_tzs, status, reference, approved_by, approved_at
    ) VALUES
        (v_settle_1, v_rest_a, '2026-12-10 00:00:00+03', '2026-12-11 00:00:00+03',
         50000, 5000, 0, 0, 0, 45000, 'APPROVED', 'SET-P44-001', v_admin_1, now() - INTERVAL '2 hours'),
        (v_settle_2, v_rest_a, '2026-12-11 00:00:00+03', '2026-12-12 00:00:00+03',
         28000, 3000, 0, 0, 0, 25000, 'APPROVED', 'SET-P44-002', v_admin_1, now() - INTERVAL '1 hour'),
        (v_settle_3, v_rest_b, '2026-12-10 00:00:00+03', '2026-12-11 00:00:00+03',
         33000, 3000, 0, 0, 0, 30000, 'APPROVED', 'SET-P44-003', v_admin_1, now() - INTERVAL '1 hour');

    -- Order + Payment + Approved Refund for Group 2
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status,
        subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, completed_at, created_at, updated_at
    ) VALUES (
        v_order_1, 'MLO-P44-001', v_cust, v_rest_a, v_branch_a, 'Delivery', 'COMPLETED', 'SUCCESS',
        15000, 2000, 0, 17000, now() - INTERVAL '23 hours', now() - INTERVAL '1 day', now() - INTERVAL '1 day'
    );

    INSERT INTO public.payments (
        id, order_id, user_id, restaurant_id,
        amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
        payment_method, method_code, payment_type, phone_number,
        status, provider, provider_reference, provider_transaction_id, merchant_reference, idempotency_key,
        webhook_verified, paid_at, confirmed_at, metadata, created_at, updated_at
    ) VALUES (
        v_pay_1, v_order_1, v_cust, v_rest_a,
        17000, 1500, 15500,
        'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712440008',
        'SUCCESS', 'selcom', 'GW-P44-001', 'GW-P44-001', 'REF-P44-001', 'idem_pay_p44_001',
        TRUE, now() - INTERVAL '1 day', now() - INTERVAL '1 day', '{}'::jsonb, now() - INTERVAL '1 day', now() - INTERVAL '1 day'
    );

    INSERT INTO public.refund_requests (
        id, order_id, payment_id, customer_user_id, restaurant_id,
        requested_amount_tzs, approved_amount_tzs, reason_code, reason_detail,
        responsibility, status, requested_by, reviewed_by, reviewed_at, idempotency_key
    ) VALUES (
        v_refund_1, v_order_1, v_pay_1, v_cust, v_rest_a,
        5000, 5000, 'MISSING_ITEM', 'Missing soda in delivery',
        'RESTAURANT'::public.refund_responsibility_enum, 'APPROVED'::public.refund_status_enum,
        v_cust, v_admin_1, now() - INTERVAL '1 hour', 'refund:p44:001'
    );
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Exactly 2-admin manual payout chain + canonical finalize_merchant_payout_rpc + idempotency
    -- ========================================================================
    BEGIN
        -- 1a. Anon & restaurant owner refused
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_1]);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'anon must be refused create_manual_payout_batch_secure'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_1]);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'owner must be refused create_manual_payout_batch_secure'; END IF;

        -- 1b. Admin 1 prepares batch
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.create_manual_payout_batch_secure(
            p_settlement_ids => ARRAY[v_settle_1],
            p_refund_ids => NULL,
            p_notes => 'P44 test payout batch 1'
        );
        v_batch_id := (v_res->>'batch_id')::UUID;

        -- 1c. Admin 1 self-approve MUST be refused (403)
        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_manual_payout_batch_secure(p_batch_id => v_batch_id);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%different admin%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Admin 1 must be refused self-approving manual payout batch'; END IF;

        -- 1d. Admin 2 approves batch
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_manual_payout_batch_secure(p_batch_id => v_batch_id);
        RESET ROLE;

        SELECT id INTO v_item_id FROM public.manual_payout_batch_items WHERE batch_id = v_batch_id LIMIT 1;

        -- 1e. Admin 1 records provider ref + proof
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.record_manual_payout_reference_secure(
            p_batch_item_id => v_item_id,
            p_provider_reference => 'SELCOM-MAN-44001',
            p_proof_storage_path => 'batches/' || v_batch_id::TEXT || '/proof1.pdf'
        );

        -- 1f. Admin 1 self-confirm MUST be refused (403)
        v_blocked := FALSE;
        BEGIN
            PERFORM public.confirm_manual_payout_item_secure(p_batch_item_id => v_item_id);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%different admin%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Admin 1 must be refused self-confirming recorded payout'; END IF;

        -- 1g. Admin 2 confirms -> reuses finalize_merchant_payout_rpc (2 admins total!)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.confirm_manual_payout_item_secure(p_batch_item_id => v_item_id);
        -- 1h. Double-confirm is idempotent
        v_res2 := public.confirm_manual_payout_item_secure(p_batch_item_id => v_item_id);
        RESET ROLE;

        IF COALESCE((v_res2->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'double confirm did not return idempotent=true: %', v_res2;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.merchant_settlements WHERE id = v_settle_1 AND status = 'PAID') THEN
            RAISE EXCEPTION 'settlement v_settle_1 was not marked PAID by canonical finalize_merchant_payout_rpc';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.merchant_payouts WHERE settlement_id = v_settle_1 AND status = 'SUCCESS' AND provider_reference = 'SELCOM-MAN-44001') THEN
            RAISE EXCEPTION 'merchant_payouts row not finalized to SUCCESS';
        END IF;
        SELECT COUNT(*) INTO v_cnt
        FROM public.financial_ledger_entries
        WHERE entry_type = 'SETTLEMENT_PAYOUT' AND restaurant_id = v_rest_a AND amount_tzs = 45000;
        IF v_cnt <> 2 THEN
            RAISE EXCEPTION 'expected exactly 2 SETTLEMENT_PAYOUT ledger entries (DEBIT+CREDIT), got %', v_cnt;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = v_owner_a AND type = 'PAYOUT_PAID') THEN
            RAISE EXCEPTION 'restaurant owner was not notified of PAYOUT_PAID';
        END IF;

        INSERT INTO _p44_results VALUES (1, '2-admin manual payout chain + canonical finalize_merchant_payout_rpc + idempotency', TRUE, 'A1->A2->A1->A2 succeeded, PAID + 2 SETTLEMENT_PAYOUT entries + idempotent repeat');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (1, '2-admin manual payout chain + canonical finalize_merchant_payout_rpc + idempotency', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Manual customer refund confirmation reuses finalize_refund_provider_result
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.create_manual_payout_batch_secure(
            p_settlement_ids => NULL,
            p_refund_ids => ARRAY[v_refund_1],
            p_notes => 'P44 manual refund batch'
        );
        v_batch_id := (v_res->>'batch_id')::UUID;
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_manual_payout_batch_secure(p_batch_id => v_batch_id);
        RESET ROLE;

        SELECT id INTO v_item_id FROM public.manual_payout_batch_items WHERE batch_id = v_batch_id LIMIT 1;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.record_manual_payout_reference_secure(
            p_batch_item_id => v_item_id,
            p_provider_reference => 'SELCOM-REF-44001',
            p_proof_storage_path => 'batches/' || v_batch_id::TEXT || '/refund1.png'
        );
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.confirm_manual_payout_item_secure(p_batch_item_id => v_item_id);
        -- Second confirm must be idempotent and post no new batch
        v_res2 := public.confirm_manual_payout_item_secure(p_batch_item_id => v_item_id);
        RESET ROLE;

        IF COALESCE((v_res2->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'second confirm on manual refund item did not return idempotent=true: %', v_res2;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.refund_requests WHERE id = v_refund_1 AND status = 'REFUNDED') THEN
            RAISE EXCEPTION 'refund_requests v_refund_1 was not finalized to REFUNDED';
        END IF;

        DECLARE
            v_ref_batches INT;
            v_ref_entries INT;
            v_ref_debits  BIGINT;
            v_ref_credits BIGINT;
        BEGIN
            SELECT COUNT(*) INTO v_ref_batches
            FROM public.financial_posting_batches
            WHERE idempotency_key = 'refund:' || v_refund_1::TEXT || ':REFUNDED'
              AND is_balanced = TRUE;

            IF v_ref_batches <> 1 THEN
                RAISE EXCEPTION 'expected exactly 1 balanced posting batch for refund:%:REFUNDED, got %', v_refund_1, v_ref_batches;
            END IF;

            SELECT
                COUNT(*),
                COALESCE(SUM(e.amount_tzs) FILTER (WHERE e.direction = 'DEBIT'), 0),
                COALESCE(SUM(e.amount_tzs) FILTER (WHERE e.direction = 'CREDIT'), 0)
            INTO v_ref_entries, v_ref_debits, v_ref_credits
            FROM public.financial_ledger_entries e
            JOIN public.financial_posting_batches b ON b.id = e.batch_id
            WHERE b.idempotency_key = 'refund:' || v_refund_1::TEXT || ':REFUNDED'
              AND e.entry_type = 'REFUND_REVERSAL';

            IF v_ref_entries <> 2 OR v_ref_debits <> 5000 OR v_ref_credits <> 5000 THEN
                RAISE EXCEPTION 'expected 2 REFUND_REVERSAL entries with DEBIT=CREDIT=5000, got entries=%, debit=%, credit=%',
                    v_ref_entries, v_ref_debits, v_ref_credits;
            END IF;
        END;

        INSERT INTO _p44_results VALUES (2, 'Manual refund confirmation via canonical finalize_refund_provider_result', TRUE, 'REFUNDED + 1 balanced batch + 2 REFUND_REVERSAL entries (DEBIT=CREDIT=5000) + idempotent repeat');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (2, 'Manual refund confirmation via canonical finalize_refund_provider_result', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: 48-hour destination hold + name verification (stable error codes)
    -- ========================================================================
    BEGIN
        -- 3a. Beta destination is PENDING_VERIFICATION -> batch creation MUST refuse with DEST_NOT_VERIFIED
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_3]);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%DEST_NOT_VERIFIED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'unverified destination must raise DEST_NOT_VERIFIED'; END IF;

        -- 3b. Mark VERIFIED without name_verification_method -> MUST refuse with DEST_NAME_UNVERIFIED
        UPDATE public.merchant_payout_destinations
        SET verification_status = 'VERIFIED'::public.destination_verification_status_enum,
            name_verification_method = NULL
        WHERE id = v_dest_b;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_3]);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%DEST_NAME_UNVERIFIED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'destination without name check must raise DEST_NAME_UNVERIFIED'; END IF;

        -- 3c. Admin verifies destination name (ADMIN_CALL) -> still blocked by 48h hold (DEST_ON_HOLD)!
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.admin_verify_payout_destination_name_secure(
            p_destination_id => v_dest_b,
            p_method => 'ADMIN_CALL',
            p_note => 'Called owner on registered line, confirmed Beta Grill Ltd'
        );
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_3]);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%DEST_ON_HOLD%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'destination inside 48-hour hold must raise DEST_ON_HOLD'; END IF;

        -- 3d. Age destination past 48h hold -> batch creation now succeeds
        UPDATE public.merchant_payout_destinations
        SET eligible_for_payout_at = now() - INTERVAL '1 hour'
        WHERE id = v_dest_b;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_3]);
        RESET ROLE;
        IF COALESCE((v_res->>'success')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'batch creation failed after name check + 48h hold elapsed: %', v_res;
        END IF;

        INSERT INTO _p44_results VALUES (3, '48h destination hold & name verification', TRUE, 'DEST_NOT_VERIFIED, DEST_NAME_UNVERIFIED, DEST_ON_HOLD enforced; allowed after ADMIN_CALL + 48h');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (3, '48h destination hold & name verification', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: mark_manual_payout_item_failed_secure (returns unconfirmed to queue; refuses confirmed)
    -- ========================================================================
    BEGIN
        -- Create batch for v_settle_2, then mark it failed
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_2]);
        v_batch_id := (v_res->>'batch_id')::UUID;
        SELECT id INTO v_item_id2 FROM public.manual_payout_batch_items WHERE batch_id = v_batch_id LIMIT 1;

        PERFORM public.mark_manual_payout_item_failed_secure(
            p_batch_item_id => v_item_id2,
            p_reason => 'Bank rejected transfer due to temporary switch maintenance'
        );

        -- Trying to fail an already-confirmed item from Group 1 MUST raise 409
        SELECT id INTO v_item_id FROM public.manual_payout_batch_items WHERE settlement_id = v_settle_1 AND status = 'CONFIRMED' LIMIT 1;
        v_blocked := FALSE;
        BEGIN
            PERFORM public.mark_manual_payout_item_failed_secure(
                p_batch_item_id => v_item_id,
                p_reason => 'Attempt to alter confirmed item'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%409%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'confirmed item must never be marked failed/edited'; END IF;

        -- Settlement v_settle_2 is back in APPROVED and can be re-batched cleanly
        IF NOT EXISTS (SELECT 1 FROM public.merchant_settlements WHERE id = v_settle_2 AND status = 'APPROVED') THEN
            RAISE EXCEPTION 'failed item did not return settlement v_settle_2 to APPROVED';
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_2]);
        RESET ROLE;
        IF COALESCE((v_res->>'success')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'returned settlement could not be re-batched: %', v_res;
        END IF;

        INSERT INTO _p44_results VALUES (4, 'mark_manual_payout_item_failed_secure & confirmed immutability', TRUE, 'unconfirmed returned to queue & re-batched, confirmed refused 409');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (4, 'mark_manual_payout_item_failed_secure & confirmed immutability', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Statement CSV reconciliation (self-contained; IGNORED_UNRELATED vs own-ref mismatch pause)
    -- ========================================================================
    BEGIN
        -- Create Group 5's own confirmed merchant payout (independent of Group 1)
        INSERT INTO public.merchant_payouts (
            settlement_id, restaurant_id, destination_id,
            destination_type_snapshot, provider_snapshot, masked_identifier_snapshot, account_name_snapshot,
            amount_tzs, currency, provider, provider_reference,
            status, idempotency_key, processing_at, completed_at, released_by
        ) VALUES (
            v_settle_2, v_rest_a, v_dest_a,
            'MOBILE_MONEY', 'MPESA', '***001', 'Alpha Kitchen Ltd',
            25000, 'TZS', 'MPESA', 'SELCOM-REC-44005',
            'SUCCESS'::public.merchant_payout_status_enum, 'p44_grp5_rec_payout',
            now() - INTERVAL '1 hour', now() - INTERVAL '30 minutes', v_admin_2
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        -- 5a. Unrelated bank fee + matched our payout ref -> 0 mismatches, payouts NOT paused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.import_payout_reconciliation_csv_secure(
            p_provider => 'SELCOM',
            p_rows => jsonb_build_array(
                jsonb_build_object('reference', 'SELCOM-REC-44005', 'amount_tzs', 25000, 'status', 'SUCCESS', 'narration', 'Alpha payout'),
                jsonb_build_object('reference', 'BANK-FEE-20261214', 'amount_tzs', 1500, 'status', 'DEBIT', 'narration', 'Monthly account fee')
            )
        );
        RESET ROLE;

        IF COALESCE((v_res->>'matched')::int, 0) <> 1
           OR COALESCE((v_res->>'ignored_unrelated')::int, 0) <> 1
           OR COALESCE((v_res->>'mismatched')::int, 0) <> 0
           OR COALESCE((v_res->>'payouts_paused')::boolean, TRUE) IS TRUE THEN
            RAISE EXCEPTION 'unrelated bank line should be IGNORED_UNRELATED and not pause payouts: %', v_res;
        END IF;

        -- 5b. Mismatched amount on our known reference -> pauses payouts!
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.import_payout_reconciliation_csv_secure(
            p_provider => 'SELCOM',
            p_rows => jsonb_build_array(
                jsonb_build_object('reference', 'SELCOM-REC-44005', 'amount_tzs', 26000, 'status', 'SUCCESS', 'narration', 'Alpha payout mismatch')
            )
        );
        RESET ROLE;

        IF COALESCE((v_res->>'mismatched')::int, 0) <> 1
           OR COALESCE((v_res->>'payouts_paused')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'own-ref amount mismatch must pause payouts: %', v_res;
        END IF;

        -- 5c. Batch creation while paused MUST raise 423 PAYOUTS_PAUSED
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_manual_payout_batch_secure(p_settlement_ids => ARRAY[v_settle_2]);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%PAYOUTS_PAUSED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'paused payouts must raise 423 PAYOUTS_PAUSED'; END IF;

        -- 5d. Unpause payouts with audit reason
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.admin_unpause_payouts_after_reconciliation_secure(
            p_reason => 'Investigated TZS 1,000 provider fee line; resolved with bank'
        );
        RESET ROLE;

        IF EXISTS (SELECT 1 FROM public.platform_financial_settings WHERE payouts_paused_for_reconciliation = TRUE) THEN
            RAISE EXCEPTION 'payouts remained paused after admin_unpause_payouts_after_reconciliation_secure';
        END IF;

        INSERT INTO _p44_results VALUES (5, 'Reconciliation CSV (IGNORED_UNRELATED vs own-ref mismatch pause)', TRUE, 'self-contained: unrelated ignored, mismatch paused (423 PAYOUTS_PAUSED), unpause ok');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (5, 'Reconciliation CSV (IGNORED_UNRELATED vs own-ref mismatch pause)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Two-admin PAYOUT_MODE switch + contract guard + daily limit + ledger balance
    -- ========================================================================
    BEGIN
        -- 6a. Switching to API refused while selcom_payout_contract_verified = FALSE
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_payout_mode_switch_secure(
                p_to_mode => 'API',
                p_reason => 'Attempting API switch before contract verified'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%contract is verified%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'API mode switch must be refused when selcom_payout_contract_verified=FALSE'; END IF;

        -- 6b. Mark contract verified -> Admin 1 requests -> Admin 1 self-approve refused -> Admin 2 approves
        UPDATE public.platform_financial_settings SET selcom_payout_contract_verified = TRUE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_payout_mode_switch_secure(
            p_to_mode => 'API',
            p_reason => 'Selcom contract signed and verified in staging'
        );
        v_sw_id := (v_res->>'request_id')::UUID;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_payout_mode_switch_secure(p_request_id => v_sw_id, p_approve => TRUE);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%different admin%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Admin 1 must not self-approve payout mode switch'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_payout_mode_switch_secure(p_request_id => v_sw_id, p_approve => TRUE);
        RESET ROLE;

        IF NOT EXISTS (SELECT 1 FROM public.platform_financial_settings WHERE payout_mode = 'API') THEN
            RAISE EXCEPTION 'payout_mode did not switch to API after two-admin approval';
        END IF;

        -- 6c. Unified Money-Out queue RPC returns data for admin
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_money_out_queue(p_status => 'ALL', p_limit => 50);
        RESET ROLE;
        IF (v_res->>'payout_mode') <> 'API' THEN
            RAISE EXCEPTION 'get_admin_money_out_queue returned wrong payout_mode: %', v_res->>'payout_mode';
        END IF;

        -- 6d. Global double-entry ledger balance check (DEBIT = CREDIT per batch)
        SELECT COUNT(*) INTO v_unbal
        FROM (
            SELECT batch_id
            FROM public.financial_ledger_entries
            GROUP BY batch_id
            HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
                <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        ) q;
        IF v_unbal > 0 THEN
            RAISE EXCEPTION '% unbalanced ledger batch(es) found', v_unbal;
        END IF;

        INSERT INTO _p44_results VALUES (6, 'PAYOUT_MODE switch + contract guard + queue + DEBIT=CREDIT', TRUE, 'contract guard enforced, 2-admin switch ok, queue ok, ledger balanced');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p44_results VALUES (6, 'PAYOUT_MODE switch + contract guard + queue + DEBIT=CREDIT', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY: Print EVERY PASS / FAIL line, then fail CI if any group failed
    -- ========================================================================
    RAISE NOTICE '================ P4-4 SQL TEST PACK SUMMARY ================';
    FOR v_rec IN SELECT * FROM _p44_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;
    RAISE NOTICE '============================================================';

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'FAIL: P4-4 SQL test suite had % failing group(s). See PASS/FAIL list above.', v_failed;
    END IF;
END $$;

ROLLBACK;
