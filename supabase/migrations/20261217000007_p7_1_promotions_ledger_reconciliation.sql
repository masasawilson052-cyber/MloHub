-- ============================================================================
-- P7-1 (Part 3): Ledger, Reconciliation, Settlement V2, Receipts & Refund
-- updates for restaurant-funded and platform-funded promotions.
-- Recreated from latest definitions with diff-only changes.
-- ============================================================================

-- 1. post_restaurant_ledger_movement_internal (allow PROMOTION_PLATFORM_FUNDED)
CREATE OR REPLACE FUNCTION public.post_restaurant_ledger_movement_internal(
    p_restaurant_id VARCHAR(80),
    p_entry_type public.financial_entry_type_enum,
    p_account_type public.financial_account_type_enum,
    p_direction public.financial_direction_enum,
    p_amount_tzs BIGINT,
    p_idempotency_key VARCHAR(150),
    p_description TEXT,
    p_entity_type VARCHAR(50) DEFAULT 'ADJUSTMENT',
    p_entity_id VARCHAR(80) DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing_batch_id UUID;
    v_batch_id UUID;
    v_counter_account public.financial_account_type_enum;
    v_counter_direction public.financial_direction_enum;
    v_entity_id VARCHAR(80);
BEGIN
    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Ledger movement amount must be positive.';
    END IF;

    IF p_entry_type NOT IN (
        'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
        'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum,
        'FINANCIAL_ADJUSTMENT'::public.financial_entry_type_enum,
        'OPENING_BALANCE'::public.financial_entry_type_enum,
        'CARRY_FORWARD'::public.financial_entry_type_enum
    ) THEN
        RAISE EXCEPTION '400 Bad Request: Entry type % is posted by its canonical RPC, not post_restaurant_ledger_movement_internal.', p_entry_type;
    END IF;

    IF p_account_type NOT IN (
        'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
        'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
    ) THEN
        RAISE EXCEPTION '400 Bad Request: Account type must be RESTAURANT_PAYABLE or RESTAURANT_RECEIVABLE.';
    END IF;

    SELECT id INTO v_existing_batch_id
    FROM public.financial_posting_batches
    WHERE idempotency_key = p_idempotency_key;

    IF v_existing_batch_id IS NOT NULL THEN
        RETURN v_existing_batch_id;
    END IF;

    v_counter_direction := CASE
        WHEN p_direction = 'CREDIT'::public.financial_direction_enum
            THEN 'DEBIT'::public.financial_direction_enum
        ELSE 'CREDIT'::public.financial_direction_enum
    END;

    v_counter_account := CASE
        WHEN p_entry_type IN (
            'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum
        ) THEN 'PLATFORM_REVENUE'::public.financial_account_type_enum
        ELSE 'ADJUSTMENT'::public.financial_account_type_enum
    END;

    v_entity_id := COALESCE(p_entity_id, p_restaurant_id);

    INSERT INTO public.financial_posting_batches (
        batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
        p_entry_type::TEXT, p_amount_tzs, TRUE, p_idempotency_key
    )
    RETURNING id INTO v_batch_id;

    INSERT INTO public.financial_ledger_entries (
        batch_id, entry_type, entity_type, entity_id,
        restaurant_id, currency, amount_tzs, direction, account_type,
        reference_type, reference_id, description, created_by_type,
        idempotency_key, metadata
    ) VALUES (
        v_batch_id, p_entry_type, p_entity_type, v_entity_id,
        p_restaurant_id, 'TZS', p_amount_tzs, p_direction, p_account_type,
        p_entity_type, v_entity_id, p_description, 'SYSTEM',
        p_idempotency_key || ':primary',
        COALESCE(p_metadata, '{}'::jsonb)
    );

    INSERT INTO public.financial_ledger_entries (
        batch_id, entry_type, entity_type, entity_id,
        restaurant_id, currency, amount_tzs, direction, account_type,
        reference_type, reference_id, description, created_by_type,
        idempotency_key, metadata
    ) VALUES (
        v_batch_id, p_entry_type, p_entity_type, v_entity_id,
        NULL, 'TZS', p_amount_tzs, v_counter_direction, v_counter_account,
        p_entity_type, v_entity_id, p_description, 'SYSTEM',
        p_idempotency_key || ':counter',
        COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object('counterparty_restaurant_id', p_restaurant_id)
    );

    RETURN v_batch_id;
END;
$$;

-- 2. finalize_payment_capture_rpc (commission base = subtotal - restaurant_funded_discount_tzs; posts PROMOTION_* entries)
CREATE OR REPLACE FUNCTION public.finalize_payment_capture_rpc(
    p_payment_id VARCHAR(80),
    p_provider_reference TEXT,
    p_gateway_reference TEXT,
    p_captured_amount_tzs BIGINT,
    p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment RECORD;
    v_order RECORD;
    v_res RECORD;
    v_batch_id UUID;
    v_food_tzs BIGINT := 0;
    v_service_fee_tzs BIGINT := 0;
    v_delivery_fee_tzs BIGINT := 0;
    v_rest_disc_tzs BIGINT := 0;
    v_plat_disc_tzs BIGINT := 0;
    v_comm_base_tzs BIGINT := 0;
    v_commission_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_rest_gross_credit_tzs BIGINT := 0;
    v_commission_bps INTEGER := 800;
    v_policy_id UUID := NULL;
    v_commission_reason TEXT := 'DEFAULT';
    v_authoritative_total BIGINT := 0;
    v_owed_now BIGINT := 0;
    v_to_receivable BIGINT := 0;
    v_excess_to_payable BIGINT := 0;
    v_receipt_no VARCHAR(30) := NULL;
BEGIN
    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record % not found', p_payment_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.financial_posting_batches
        WHERE idempotency_key = p_idempotency_key
    ) THEN
        RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Payment capture already processed (idempotent)');
    END IF;

    IF v_payment.amount_tzs <> p_captured_amount_tzs THEN
        RAISE EXCEPTION 'Captured amount % does not match recorded payment amount %',
            p_captured_amount_tzs, v_payment.amount_tzs;
    END IF;

    -- Case 0: COMMISSION_SETTLEMENT
    IF v_payment.payment_type = 'COMMISSION_SETTLEMENT' THEN
        IF v_payment.restaurant_id IS NULL THEN
            RAISE EXCEPTION 'COMMISSION_SETTLEMENT payment % missing restaurant_id', v_payment.id;
        END IF;

        SELECT GREATEST(0, COALESCE(SUM(
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
        ), 0))::BIGINT
        INTO v_owed_now
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_payment.restaurant_id
          AND fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum;

        v_to_receivable := LEAST(p_captured_amount_tzs, v_owed_now);
        v_excess_to_payable := p_captured_amount_tzs - v_to_receivable;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('COMMISSION_SETTLEMENT', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
            description, idempotency_key
        ) VALUES (
            v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
            NULL, v_payment.user_id, v_payment.id, p_captured_amount_tzs,
            'DEBIT', 'PROVIDER_RECEIVABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
            'Restaurant commission settlement collected via payment gateway',
            p_idempotency_key || '_debit_prov'
        );

        IF v_to_receivable > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
                v_payment.restaurant_id, v_payment.user_id, v_payment.id, v_to_receivable,
                'CREDIT', 'RESTAURANT_RECEIVABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
                'Commission settlement applied to MloHub receivable',
                p_idempotency_key || '_credit_recv'
            );
        END IF;

        IF v_excess_to_payable > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', v_payment.id,
                v_payment.restaurant_id, v_payment.user_id, v_payment.id, v_excess_to_payable,
                'CREDIT', 'RESTAURANT_PAYABLE', 'COMMISSION_SETTLEMENT', v_payment.id,
                'Overpayment excess credited to restaurant payable balance',
                p_idempotency_key || '_credit_excess_pay'
            );
        END IF;

        PERFORM public.close_and_verify_posting_batch(v_batch_id);

        UPDATE public.payments
        SET status = 'SUCCESS',
            paid_at = clock_timestamp(),
            webhook_verified = TRUE,
            provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
            provider_reference = COALESCE(p_provider_reference, provider_reference),
            updated_at = clock_timestamp()
        WHERE id = v_payment.id;

        PERFORM public._evaluate_restaurant_cash_debt_limit(v_payment.restaurant_id);

        RETURN jsonb_build_object(
            'success', true,
            'payment_id', v_payment.id,
            'payment_type', 'COMMISSION_SETTLEMENT',
            'batch_id', v_batch_id,
            'applied_to_receivable_tzs', v_to_receivable,
            'excess_to_payable_tzs', v_excess_to_payable,
            'amount_tzs', p_captured_amount_tzs
        );
    END IF;

    -- Case A: Standard Order
    IF v_payment.order_id IS NOT NULL THEN
        SELECT * INTO v_order FROM public.orders WHERE id = v_payment.order_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Linked order % not found', v_payment.order_id; END IF;

        v_food_tzs := v_order.subtotal_tzs;
        v_service_fee_tzs := v_order.service_fee_tzs;
        v_delivery_fee_tzs := COALESCE(v_order.delivery_fee_tzs, 0);
        v_rest_disc_tzs := COALESCE(v_order.restaurant_funded_discount_tzs, 0);
        v_plat_disc_tzs := COALESCE(v_order.platform_funded_discount_tzs, 0);
        v_authoritative_total := v_order.total_tzs;

        SELECT bps, policy_id, reason
        INTO v_commission_bps, v_policy_id, v_commission_reason
        FROM public.resolve_commission_bps(v_order.restaurant_id, v_order.dining_option, v_order.created_at);

        v_commission_bps := COALESCE(v_commission_bps, 800);
        v_commission_reason := COALESCE(v_commission_reason, 'DEFAULT');
        v_comm_base_tzs := GREATEST(0, v_food_tzs - v_rest_disc_tzs);
        v_commission_tzs := (v_comm_base_tzs * v_commission_bps + 5000) / 10000;
        v_net_payable_tzs := GREATEST(0, v_food_tzs - v_rest_disc_tzs - v_commission_tzs + v_delivery_fee_tzs);
        v_rest_gross_credit_tzs := v_net_payable_tzs + v_rest_disc_tzs - v_plat_disc_tzs;

        IF v_authoritative_total <> p_captured_amount_tzs THEN
            RAISE EXCEPTION 'Authoritative order total % does not match captured amount %',
                v_authoritative_total, p_captured_amount_tzs;
        END IF;

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            restaurant_funded_discount_tzs, platform_funded_discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order.id, v_order.restaurant_id, v_payment.id, v_food_tzs,
            v_service_fee_tzs, v_delivery_fee_tzs, v_rest_disc_tzs + v_plat_disc_tzs,
            v_rest_disc_tzs, v_plat_disc_tzs,
            v_commission_tzs, v_net_payable_tzs, v_policy_id,
            v_commission_bps, 'TZS', v_commission_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('PAYMENT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        IF p_captured_amount_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, p_captured_amount_tzs, 'DEBIT', 'PROVIDER_RECEIVABLE', 'ORDER_PAYMENT', v_order.order_number,
                'Customer payment collected via payment gateway', p_idempotency_key || '_debit_prov'
            );
        END IF;

        IF v_rest_gross_credit_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_rest_gross_credit_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'ORDER_PAYMENT', v_order.order_number,
                'Merchant payable entitlement for order food and delivery', p_idempotency_key || '_credit_rest'
            );
        END IF;

        IF (v_commission_tzs + v_service_fee_tzs) > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PLATFORM_COMMISSION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, (v_commission_tzs + v_service_fee_tzs), 'CREDIT', 'PLATFORM_REVENUE', 'ORDER_PAYMENT', v_order.order_number,
                'Platform commission and customer service fee revenue', p_idempotency_key || '_credit_plat'
            );
        END IF;

        IF v_rest_disc_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PROMOTION_RESTAURANT_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_rest_disc_tzs, 'DEBIT', 'RESTAURANT_PAYABLE', 'PROMOTION', v_order.order_number,
                'Restaurant-funded promotion discount deducted from merchant payable', p_idempotency_key || '_debit_rest_promo'
            );
        END IF;

        IF v_plat_disc_tzs > 0 THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
                payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
                description, idempotency_key
            ) VALUES (
                v_batch_id, 'PROMOTION_PLATFORM_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_plat_disc_tzs, 'DEBIT', 'PLATFORM_REVENUE', 'PROMOTION', v_order.order_number,
                'Platform-funded promotion expense', p_idempotency_key || '_debit_plat_promo'
            ), (
                v_batch_id, 'PROMOTION_PLATFORM_FUNDED', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
                v_payment.id, v_plat_disc_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'PROMOTION', v_order.order_number,
                'Platform-funded promotion credited to merchant payable', p_idempotency_key || '_credit_rest_promo'
            );
        END IF;

        PERFORM public.close_and_verify_posting_batch(v_batch_id);

        UPDATE public.orders
        SET payment_status = 'SUCCESS', updated_at = clock_timestamp()
        WHERE id = v_order.id;

    -- Case B: Reservation Deposit
    ELSIF v_payment.reservation_id IS NOT NULL THEN
        SELECT * INTO v_res FROM public.reservations WHERE id = v_payment.reservation_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Linked reservation % not found', v_payment.reservation_id; END IF;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('RESERVATION_DEPOSIT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
            description, idempotency_key
        ) VALUES (
            v_batch_id, 'RESERVATION_DEPOSIT_HELD', 'RESERVATION', v_res.id, v_res.restaurant_id, v_payment.user_id,
            v_payment.id, p_captured_amount_tzs, 'DEBIT', 'PROVIDER_RECEIVABLE', 'RESERVATION_DEPOSIT', v_res.id,
            'Reservation deposit captured via provider', p_idempotency_key || '_debit_prov'
        ), (
            v_batch_id, 'RESERVATION_DEPOSIT_HELD', 'RESERVATION', v_res.id, v_res.restaurant_id, v_payment.user_id,
            v_payment.id, p_captured_amount_tzs, 'CREDIT', 'RESERVATION_DEPOSIT_HOLDING', 'RESERVATION_DEPOSIT', v_res.id,
            'Reservation deposit held pending reservation fulfillment', p_idempotency_key || '_credit_holding'
        );

        PERFORM public.close_and_verify_posting_batch(v_batch_id);
    END IF;

    UPDATE public.payments
    SET status = 'SUCCESS',
        paid_at = clock_timestamp(),
        webhook_verified = TRUE,
        provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
        provider_reference = COALESCE(p_provider_reference, provider_reference),
        updated_at = clock_timestamp()
    WHERE id = v_payment.id;

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(v_payment.id, v_payment.order_id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (v_payment.id, v_payment.order_id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment.id,
        'batch_id', v_batch_id,
        'receipt_number', v_receipt_no,
        'amount_tzs', p_captured_amount_tzs
    );
END;
$$;

-- 3. confirm_cash_received_secure (credits RESTAURANT_PAYABLE for platform-funded promo on cash order)
CREATE OR REPLACE FUNCTION public.confirm_cash_received_secure(
    p_order_id VARCHAR(80),
    p_amount_tzs BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_order RECORD;
    v_snap RECORD;
    v_dispute_id UUID;
    v_receivable_due BIGINT := 0;
    v_batch_id UUID := NULL;
    v_promo_batch_id UUID := NULL;
    v_receipt_no VARCHAR(30) := NULL;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id; END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR (
            NOT public.is_admin(v_uid)
            AND NOT public.has_restaurant_permission(v_uid, v_order.restaurant_id, 'MANAGE_ORDERS')
        ) THEN
            RAISE EXCEPTION '403 Forbidden: MANAGE_ORDERS or admin access required.';
        END IF;
    END IF;

    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    IF v_order.status = 'COMPLETED' AND v_order.cash_confirmed_at IS NOT NULL THEN
        SELECT receipt_number INTO v_receipt_no FROM public.payment_receipts WHERE order_id = v_order.id LIMIT 1;
        RETURN jsonb_build_object(
            'success', TRUE, 'idempotent', TRUE, 'order_id', v_order.id,
            'cash_collected_tzs', v_order.cash_collected_tzs, 'receipt_number', v_receipt_no
        );
    END IF;

    IF v_order.status NOT IN ('READY'::public.order_status_enum, 'OUT_FOR_DELIVERY'::public.order_status_enum) THEN
        RAISE EXCEPTION '409 Conflict: Order must be READY or OUT_FOR_DELIVERY before confirming cash (current: %).', v_order.status;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.financial_disputes fd
        WHERE fd.entity_type = 'ORDER' AND fd.entity_id = p_order_id
          AND fd.reason_code = 'CASH_AMOUNT_MISMATCH'
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
    ) THEN
        RAISE EXCEPTION '409 Conflict: Cash confirmation for order % is already under admin review.', p_order_id;
    END IF;

    IF p_amount_tzs IS NULL OR p_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Cash amount must be non-negative.';
    END IF;

    IF p_amount_tzs <> v_order.total_tzs THEN
        INSERT INTO public.financial_disputes (
            dispute_type, entity_type, entity_id, customer_user_id, restaurant_id,
            disputed_amount_tzs, opened_by, reason_code, description, status
        ) VALUES (
            'PAYMENT_MISMATCH'::public.financial_dispute_type_enum, 'ORDER', v_order.id,
            v_order.user_id, v_order.restaurant_id, ABS(v_order.total_tzs - p_amount_tzs),
            COALESCE(v_uid, v_order.user_id), 'CASH_AMOUNT_MISMATCH',
            'Restaurant reported cash received TZS ' || p_amount_tzs::TEXT || ' vs order total TZS ' || v_order.total_tzs::TEXT,
            'UNDER_REVIEW'::public.financial_dispute_status_enum
        ) RETURNING id INTO v_dispute_id;

        RETURN jsonb_build_object(
            'success', TRUE, 'disputed', TRUE, 'dispute_id', v_dispute_id,
            'expected_total_tzs', v_order.total_tzs, 'reported_amount_tzs', p_amount_tzs
        );
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Missing order_financial_snapshots for cash order %.', v_order.id;
    END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum, v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee for ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'cash_collected_tzs', p_amount_tzs)
        );
    END IF;

    IF COALESCE(v_order.platform_funded_discount_tzs, 0) > 0 THEN
        v_promo_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum,
            'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
            'CREDIT'::public.financial_direction_enum, v_order.platform_funded_discount_tzs,
            'cash_promo_platform:' || v_order.id,
            'Platform-funded promotion reimbursement for cash order ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'platform_funded_discount_tzs', v_order.platform_funded_discount_tzs)
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        payment_status = 'SUCCESS'::public.payment_status_enum,
        cash_collected_tzs = p_amount_tzs,
        cash_confirmed_at = clock_timestamp(),
        cash_confirmed_by = v_uid,
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(NULL, v_order.id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (NULL, v_order.id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', TRUE, 'disputed', FALSE, 'order_id', v_order.id,
        'cash_collected_tzs', p_amount_tzs, 'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id, 'promo_batch_id', v_promo_batch_id, 'receipt_number', v_receipt_no
    );
END;
$$;

-- 4. _issue_payment_receipt_internal (includes discount_tzs)
CREATE OR REPLACE FUNCTION public._issue_payment_receipt_internal(
    p_payment_id VARCHAR(80) DEFAULT NULL,
    p_order_id VARCHAR(80) DEFAULT NULL
)
RETURNS VARCHAR(30)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_year INTEGER := EXTRACT(YEAR FROM (v_now AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_last BIGINT;
    v_next BIGINT;
    v_existing VARCHAR(30);
    v_receipt_no VARCHAR(30);
    v_payment RECORD;
    v_order RECORD;
    v_rest RECORD;
    v_cfg RECORD;
    v_items JSONB := '[]'::jsonb;
    v_target_order_id VARCHAR(80) := p_order_id;
    v_customer_id UUID;
    v_restaurant_id VARCHAR(80);
    v_subtotal BIGINT := 0;
    v_delivery BIGINT := 0;
    v_service BIGINT := 0;
    v_discount BIGINT := 0;
    v_total BIGINT := 0;
    v_method VARCHAR(30) := 'UNKNOWN';
    v_phone TEXT := NULL;
    v_prov_ref TEXT := NULL;
    v_res_id VARCHAR(80) := NULL;
    v_cm_id VARCHAR(80) := NULL;
    v_doc_time TIMESTAMPTZ := v_now;
    v_vat_active BOOLEAN := FALSE;
    v_service_vat BIGINT := 0;
    v_vat_batch_id UUID;
BEGIN
    IF p_payment_id IS NULL AND p_order_id IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: Either p_payment_id or p_order_id is required.';
    END IF;

    IF p_payment_id IS NOT NULL THEN
        SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Payment % does not exist.', p_payment_id;
        END IF;
        IF v_payment.payment_type = 'COMMISSION_SETTLEMENT' THEN
            RETURN NULL;
        END IF;
        v_target_order_id := COALESCE(v_target_order_id, v_payment.order_id);
        v_res_id := v_payment.reservation_id;
        v_cm_id := v_payment.custom_meal_request_id;
        v_doc_time := COALESCE(v_payment.paid_at, v_payment.created_at, v_now);
    END IF;

    INSERT INTO public.receipt_number_counters (receipt_year, last_number)
    VALUES (v_year, 0)
    ON CONFLICT (receipt_year) DO NOTHING;

    SELECT last_number INTO v_last
    FROM public.receipt_number_counters
    WHERE receipt_year = v_year
    FOR UPDATE;

    SELECT receipt_number INTO v_existing
    FROM public.payment_receipts
    WHERE (p_payment_id IS NOT NULL AND payment_id = p_payment_id)
       OR (v_target_order_id IS NOT NULL AND order_id = v_target_order_id)
    LIMIT 1;

    IF v_existing IS NOT NULL THEN
        RETURN v_existing;
    END IF;

    IF v_target_order_id IS NOT NULL THEN
        SELECT * INTO v_order FROM public.orders WHERE id = v_target_order_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Order % does not exist.', v_target_order_id;
        END IF;

        v_customer_id := v_order.user_id;
        v_restaurant_id := v_order.restaurant_id;
        v_subtotal := COALESCE(v_order.subtotal_tzs, 0);
        v_delivery := COALESCE(v_order.delivery_fee_tzs, 0);
        v_service := COALESCE(v_order.service_fee_tzs, 0);
        v_discount := COALESCE(v_order.discount_tzs, 0);
        v_total := COALESCE(v_order.total_tzs, 0);
        v_doc_time := COALESCE(v_order.created_at, v_doc_time);

        IF p_payment_id IS NOT NULL THEN
            v_method := COALESCE(v_payment.method_code, v_payment.payment_method::TEXT, 'ONLINE');
            v_phone := v_payment.phone_number;
            v_prov_ref := COALESCE(v_payment.provider_transaction_id, v_payment.provider_reference, v_payment.merchant_reference);
        ELSE
            v_method := 'CASH';
            v_phone := NULL;
            v_prov_ref := v_order.order_number;
        END IF;

        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'name', COALESCE(oi.item_name_snapshot, oi.item_name),
                'quantity', oi.quantity,
                'unit_price_tzs', oi.unit_price_tzs,
                'total_price_tzs', oi.total_price_tzs
            ) ORDER BY oi.id ASC
        ), '[]'::jsonb)
        INTO v_items
        FROM public.order_items oi
        WHERE oi.order_id = v_target_order_id;
    ELSE
        v_customer_id := v_payment.user_id;
        v_restaurant_id := v_payment.restaurant_id;
        v_subtotal := COALESCE(v_payment.amount_tzs, 0);
        v_total := COALESCE(v_payment.amount_tzs, 0);
        v_method := COALESCE(v_payment.method_code, v_payment.payment_method::TEXT, 'ONLINE');
        v_phone := v_payment.phone_number;
        v_prov_ref := COALESCE(v_payment.provider_transaction_id, v_payment.provider_reference, v_payment.merchant_reference);
    END IF;

    SELECT name, NULLIF(trim(COALESCE(tin_number, '')), '') AS tin_number
    INTO v_rest
    FROM public.restaurants
    WHERE id = v_restaurant_id;

    SELECT
        COALESCE(NULLIF(trim(platform_legal_name), ''), 'MloHub') AS plat_name,
        NULLIF(trim(COALESCE(platform_tin, '')), '') AS plat_tin,
        COALESCE(vat_registered, FALSE) AS vat_registered,
        vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from
    INTO v_cfg
    FROM public.platform_financial_settings
    LIMIT 1;

    v_vat_active := (
        COALESCE(v_cfg.vat_registered, FALSE) = TRUE
        AND v_cfg.vat_effective_from IS NOT NULL
        AND v_doc_time >= v_cfg.vat_effective_from
    );
    IF v_vat_active AND v_service > 0 THEN
        v_service_vat := public._compute_vat_tzs(v_service, v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive);
    END IF;

    UPDATE public.receipt_number_counters
    SET last_number = last_number + 1
    WHERE receipt_year = v_year
    RETURNING last_number INTO v_next;

    v_receipt_no := 'MLO-' || v_year::TEXT || '-' || LPAD(v_next::TEXT, 6, '0');

    INSERT INTO public.payment_receipts (
        receipt_number, receipt_year,
        payment_id, order_id, reservation_id, custom_meal_request_id,
        customer_user_id, restaurant_id,
        restaurant_name, restaurant_tin,
        platform_name, platform_tin,
        items_snapshot, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, discount_tzs, total_tzs,
        currency, payment_method, masked_payer_phone, provider_reference,
        is_tax_invoice, vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive, service_fee_vat_tzs
    ) VALUES (
        v_receipt_no, v_year,
        p_payment_id, v_target_order_id, v_res_id, v_cm_id,
        v_customer_id, v_restaurant_id,
        COALESCE(v_rest.name, 'Restaurant'), v_rest.tin_number,
        COALESCE(v_cfg.plat_name, 'MloHub'), v_cfg.plat_tin,
        v_items, v_subtotal, v_delivery, v_service, v_discount, v_total,
        'TZS', v_method, public._mask_phone_for_receipt(v_phone), v_prov_ref,
        v_vat_active, v_vat_active,
        CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
        CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
        COALESCE(v_cfg.vat_prices_inclusive, TRUE),
        v_service_vat
    );

    IF v_service_vat > 0 THEN
        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('SERVICE_FEE_VAT', v_service_vat, FALSE, 'vat:receipt:' || v_receipt_no)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO v_vat_batch_id;

        IF v_vat_batch_id IS NOT NULL THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id,
                amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
            ) VALUES
            (
                v_vat_batch_id, 'VAT_COLLECTED', 'RECEIPT', v_receipt_no, v_restaurant_id,
                v_service_vat, 'DEBIT', 'PLATFORM_REVENUE', 'RECEIPT', v_receipt_no,
                'VAT extracted from customer service fee on ' || v_receipt_no, 'vat:receipt:' || v_receipt_no || ':dr'
            ),
            (
                v_vat_batch_id, 'VAT_COLLECTED', 'RECEIPT', v_receipt_no, v_restaurant_id,
                v_service_vat, 'CREDIT', 'VAT_PAYABLE', 'RECEIPT', v_receipt_no,
                'VAT payable on customer service fee ' || v_receipt_no, 'vat:receipt:' || v_receipt_no || ':cr'
            );
            PERFORM public.close_and_verify_posting_batch(v_vat_batch_id);
        END IF;
    END IF;

    BEGIN
        IF v_service > 0 THEN
            PERFORM public._enqueue_fiscal_receipt_internal(
                'PAYMENT_RECEIPT', v_receipt_no, v_restaurant_id, v_service, v_service_vat
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN v_receipt_no;
END;
$$;

-- 5. finalize_refund_provider_result (reverses promotion redemption on full REFUNDED; balances Case 1 with platform_funded_discount_tzs)
CREATE OR REPLACE FUNCTION public.finalize_refund_provider_result(
  p_refund_request_id UUID,
  p_provider_refund_ref TEXT,
  p_status public.refund_status_enum,
  p_failure_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_payment RECORD;
  v_order RECORD;
  v_snap RECORD;
  v_red RECORD;
  v_batch_id UUID;
  v_idem TEXT;
  v_new_total_refunded BIGINT;
  v_refund_amount BIGINT;
  v_captured_total BIGINT;
  v_platform_total BIGINT;
  v_plat_disc BIGINT := 0;
  v_has_earlier_refund BOOLEAN := FALSE;
  v_is_cancelled_order BOOLEAN := FALSE;
  v_has_snap BOOLEAN := FALSE;
  v_did_exact_reversal BOOLEAN := FALSE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_clean_ref TEXT := trim(COALESCE(p_provider_refund_ref, ''));
  v_cust RECORD;
  v_cust_lang TEXT := 'sw';
  v_cust_phone TEXT := NULL;
  v_dedupe TEXT;
  v_notif_id VARCHAR(80);
  v_token RECORD;
  v_title_en TEXT := 'Refund Confirmed';
  v_title_sw TEXT := 'Rejesho Limethibitishwa';
  v_body_en TEXT;
  v_body_sw TEXT;
BEGIN
  SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund request % not found', p_refund_request_id;
  END IF;

  IF v_req.status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Refund already completed (idempotent)');
  END IF;

  IF p_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') AND length(v_clean_ref) < 3 THEN
    RAISE EXCEPTION '400 Bad Request: Provider confirmation reference is required before marking a refund as %.', p_status;
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_req.payment_id FOR UPDATE;
  v_idem := 'refund:' || v_req.id || ':' || p_status;

  IF EXISTS (
    SELECT 1 FROM public.financial_posting_batches WHERE idempotency_key = v_idem
  ) THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Refund posting batch already recorded (idempotent)');
  END IF;

  v_refund_amount := COALESCE(v_req.approved_amount_tzs, v_req.requested_amount_tzs);

  IF p_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    IF v_req.order_id IS NOT NULL THEN
      SELECT id, status, order_number, customer_phone INTO v_order
      FROM public.orders
      WHERE id = v_req.order_id;

      IF FOUND AND v_order.status = 'CANCELLED' THEN
        v_is_cancelled_order := TRUE;
        SELECT * INTO v_snap
        FROM public.order_financial_snapshots
        WHERE order_id = v_req.order_id;
        v_has_snap := FOUND;
      END IF;
    END IF;

    v_has_earlier_refund := (COALESCE(v_payment.refunded_amount_tzs, 0) > 0)
      OR EXISTS (
        SELECT 1 FROM public.refund_requests
        WHERE payment_id = v_payment.id
          AND id <> v_req.id
          AND status IN ('REFUNDED', 'PARTIALLY_REFUNDED')
      );

    INSERT INTO public.financial_posting_batches (
      batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
      'REFUND_DISBURSEMENT', v_refund_amount, FALSE, v_idem
    ) RETURNING id INTO v_batch_id;

    IF v_is_cancelled_order AND v_has_snap THEN
      v_plat_disc := COALESCE(v_snap.platform_funded_discount_tzs, 0);
      v_platform_total := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
      v_captured_total := COALESCE(v_snap.restaurant_net_payable_tzs, 0) + v_platform_total - v_plat_disc;

      IF v_refund_amount = v_captured_total AND NOT v_has_earlier_refund THEN
        IF v_captured_total > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_captured_total, 'CREDIT', 'PROVIDER_RECEIVABLE',
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order full refund reversal to provider', v_idem || '_credit_prov'
          );
        END IF;

        IF v_plat_disc > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'PROMOTION_PLATFORM_FUNDED', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_plat_disc, 'CREDIT', 'PLATFORM_REVENUE',
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order reversal of platform-funded promotion', v_idem || '_credit_plat_promo'
          );
        END IF;

        IF COALESCE(v_snap.restaurant_net_payable_tzs, 0) > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_snap.restaurant_net_payable_tzs, 'DEBIT', 'RESTAURANT_PAYABLE',
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order reversal of merchant payable entitlement', v_idem || '_debit_rest'
          );
        END IF;

        IF v_platform_total > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_platform_total, 'DEBIT', 'PLATFORM_REVENUE',
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order reversal of platform commission and service fee', v_idem || '_debit_plat'
          );
        END IF;

        v_did_exact_reversal := TRUE;
      END IF;
    END IF;

    IF NOT v_did_exact_reversal THEN
      IF v_req.responsibility = 'PLATFORM' THEN
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'PLATFORM_REVENUE',
          'PROVIDER_REFUND', v_clean_ref, 'Platform-funded refund reversal', v_idem || '_debit_plat'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
        );
      ELSE
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'RESTAURANT_PAYABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Merchant-funded refund reversal', v_idem || '_debit_rest'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
        );
      END IF;

      IF v_is_cancelled_order THEN
        INSERT INTO public.payment_review_cases (
          payment_id, order_id, reason, amount_tzs, status
        ) VALUES (
          v_payment.id, v_req.order_id, 'CANCELLED_ORDER_PARTIAL_REFUND', v_refund_amount, 'OPEN'
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    PERFORM public.close_and_verify_posting_batch(v_batch_id);

    v_new_total_refunded := v_payment.refunded_amount_tzs + v_refund_amount;
    UPDATE public.payments
    SET refunded_amount_tzs = v_new_total_refunded,
        status = CASE WHEN v_new_total_refunded >= v_payment.amount_tzs THEN 'REFUNDED'::public.payment_status_enum ELSE status END,
        refunded_at = v_now
    WHERE id = v_payment.id;

    UPDATE public.refund_requests
    SET status = p_status,
        approved_amount_tzs = COALESCE(approved_amount_tzs, v_refund_amount),
        provider_refund_reference = v_clean_ref,
        sent_to_provider_at = COALESCE(sent_to_provider_at, v_now),
        confirmed_by_provider_at = v_now,
        completed_at = v_now,
        failure_reason = NULL
    WHERE id = v_req.id;

    -- Full refund reverses promotion redemption & restores customer's use; partial refund keeps it
    IF p_status = 'REFUNDED'::public.refund_status_enum AND v_req.order_id IS NOT NULL THEN
      UPDATE public.promotion_redemptions
      SET status = 'REVERSED',
          reversed_at = v_now
      WHERE order_id = v_req.order_id
        AND status = 'APPLIED'
      RETURNING promotion_id, discount_tzs INTO v_red;

      IF FOUND THEN
        UPDATE public.promotions
        SET spent_tzs = GREATEST(0, spent_tzs - v_red.discount_tzs),
            updated_at = v_now
        WHERE id = v_red.promotion_id;
      END IF;
    END IF;

    SELECT p.phone, p.language INTO v_cust
    FROM public.profiles p
    WHERE p.id = v_req.customer_user_id;

    v_cust_lang := CASE WHEN lower(COALESCE(v_cust.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END;
    v_cust_phone := COALESCE(
      NULLIF(trim(v_req.alt_payout_phone), ''),
      NULLIF(trim(public.normalize_tz_phone(v_cust.phone)), ''),
      NULLIF(trim(v_payment.phone_number), '')
    );
    v_dedupe := 'refund_confirmed:' || v_req.id::TEXT;
    v_body_en := 'Your refund of TZS ' || v_refund_amount::TEXT || ' has been confirmed by the provider (Ref: ' || v_clean_ref || '). Money has been sent to your number.';
    v_body_sw := 'Rejesho lako la TZS ' || v_refund_amount::TEXT || ' limethibitishwa na mtoa huduma (Kumb: ' || v_clean_ref || '). Pesa imetumwa kwenye namba yako.';

    PERFORM public.emit_notification_event(
      p_event_type := 'REFUND_PROCESSED'::public.notification_event_type_enum,
      p_aggregate_type := 'REFUND',
      p_aggregate_id := v_req.id::TEXT,
      p_payload := jsonb_build_object(
        'refund_request_id', v_req.id,
        'order_id', v_req.order_id,
        'amount_tzs', v_refund_amount,
        'provider_refund_reference', v_clean_ref,
        'customer_user_id', v_req.customer_user_id,
        'dedupe_key', v_dedupe
      ),
      p_idempotency_key := v_dedupe,
      p_priority := 'HIGH'::public.notification_priority_enum,
      p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    INSERT INTO public.notifications (
      user_id, type, category, title_en, title_sw, message_en, message_sw,
      action_type, data, communication_class, priority, locale, dedupe_key
    ) VALUES (
      v_req.customer_user_id, 'REFUND_PROCESSED', 'PAYMENT'::public.notification_category_enum,
      v_title_en, v_title_sw, v_body_en, v_body_sw,
      'OPEN_ORDER', jsonb_build_object('order_id', v_req.order_id, 'refund_request_id', v_req.id, 'amount_tzs', v_refund_amount, 'provider_refund_reference', v_clean_ref),
      'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
      v_cust_lang, v_dedupe
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO v_notif_id;

    IF v_notif_id IS NOT NULL THEN
      IF v_cust_phone IS NOT NULL THEN
        INSERT INTO public.notification_deliveries (
          notification_id, user_id, channel, recipient_address, provider, status,
          idempotency_key, locale, rendered_title, rendered_body
        ) VALUES (
          v_notif_id, v_req.customer_user_id, 'SMS'::public.notification_channel_enum,
          v_cust_phone, 'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
          v_dedupe || ':sms', v_cust_lang,
          CASE WHEN v_cust_lang = 'en' THEN v_title_en ELSE v_title_sw END,
          CASE WHEN v_cust_lang = 'en' THEN v_body_en ELSE v_body_sw END
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;

      FOR v_token IN
        SELECT id, expo_token FROM public.push_tokens
        WHERE user_id = v_req.customer_user_id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
      LOOP
        INSERT INTO public.notification_deliveries (
          notification_id, user_id, channel, recipient_address, provider, status,
          idempotency_key, locale, rendered_title, rendered_body
        ) VALUES (
          v_notif_id, v_req.customer_user_id, 'PUSH'::public.notification_channel_enum,
          v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
          v_dedupe || ':push:' || v_token.id, v_cust_lang,
          CASE WHEN v_cust_lang = 'en' THEN v_title_en ELSE v_title_sw END,
          CASE WHEN v_cust_lang = 'en' THEN v_body_en ELSE v_body_sw END
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
      END LOOP;
    END IF;

  ELSIF p_status = 'PROVIDER_PROCESSING'::public.refund_status_enum THEN
    UPDATE public.refund_requests
    SET status = p_status,
        provider_refund_reference = COALESCE(NULLIF(v_clean_ref, ''), provider_refund_reference),
        sent_to_provider_at = COALESCE(sent_to_provider_at, v_now)
    WHERE id = v_req.id;
  ELSE
    UPDATE public.refund_requests
    SET status = p_status,
        failure_reason = p_failure_reason
    WHERE id = v_req.id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'refund_request_id', p_refund_request_id,
    'status', p_status,
    'provider_refund_reference', NULLIF(v_clean_ref, ''),
    'exact_cancelled_order_reversal', v_did_exact_reversal
  );
END;
$$;

-- 6. calculate_merchant_settlement_v2 (includes PROMOTION_PLATFORM_FUNDED & PROMOTION_RESTAURANT_FUNDED in online net)
CREATE OR REPLACE FUNCTION public.calculate_merchant_settlement_v2(
    p_restaurant_id VARCHAR(80),
    p_period_start TIMESTAMPTZ,
    p_period_end TIMESTAMPTZ,
    p_settlement_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_settlement_date DATE := COALESCE(p_settlement_date, (p_period_start AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_schedule TEXT := 'DAILY';
    v_weekday SMALLINT := 2;
    v_min_payout BIGINT := 5000;
    v_carried_in BIGINT := 0;
    v_online_net BIGINT := 0;
    v_refunds BIGINT := 0;
    v_adjustments BIGINT := 0;
    v_cash_commission BIGINT := 0;
    v_item_count INTEGER := 0;
    v_computed_net BIGINT := 0;
    v_net_payable BIGINT := 0;
    v_carried_out BIGINT := 0;
    v_carry_reason TEXT := NULL;
    v_status public.merchant_settlement_status_enum;
    v_expected_payout_date DATE;
    v_settlement_id UUID;
    v_ref VARCHAR(100);
    v_entry RECORD;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for calculate_merchant_settlement_v2.';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('settlement_v2:' || p_restaurant_id || ':' || p_period_start::TEXT || ':' || p_period_end::TEXT)
    );

    IF EXISTS (
        SELECT 1 FROM public.merchant_settlements
        WHERE restaurant_id = p_restaurant_id
          AND period_start = p_period_start
          AND period_end = p_period_end
          AND status <> 'CANCELLED'::public.merchant_settlement_status_enum
    ) THEN
        RAISE EXCEPTION '409 Conflict: Settlement already exists for restaurant % and period [% - %].',
            p_restaurant_id, p_period_start, p_period_end;
    END IF;

    SELECT COALESCE(r.payout_schedule, 'DAILY'), COALESCE(r.payout_weekday, 2)
    INTO v_schedule, v_weekday
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    SELECT COALESCE(min_payout_amount_tzs, 5000)
    INTO v_min_payout
    FROM public.platform_financial_settings
    LIMIT 1;

    SELECT COALESCE(ms.carried_out_balance_tzs, 0)::BIGINT
    INTO v_carried_in
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.period_end <= p_period_start
      AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
    ORDER BY ms.period_end DESC, ms.created_at DESC
    LIMIT 1;
    v_carried_in := COALESCE(v_carried_in, 0);

    SELECT
        (
            COALESCE(SUM(fle.amount_tzs) FILTER (
                WHERE fle.entry_type IN (
                    'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                    'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum
                )
                  AND fle.direction = 'CREDIT'
            ), 0)
            - COALESCE(SUM(fle.amount_tzs) FILTER (
                WHERE fle.entry_type = 'PROMOTION_RESTAURANT_FUNDED'::public.financial_entry_type_enum
                  AND fle.direction = 'DEBIT'
            ), 0)
        )::BIGINT,
        COALESCE(SUM(fle.amount_tzs) FILTER (
            WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
              AND fle.direction = 'DEBIT'
        ), 0)::BIGINT,
        COALESCE(SUM(
            CASE
                WHEN fle.entry_type NOT IN (
                    'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                    'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum,
                    'PROMOTION_RESTAURANT_FUNDED'::public.financial_entry_type_enum,
                    'REFUND_REVERSAL'::public.financial_entry_type_enum
                ) THEN
                    CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
                ELSE 0
            END
        ), 0)::BIGINT,
        COUNT(*)::INTEGER
    INTO v_online_net, v_refunds, v_adjustments, v_item_count
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
      AND fle.occurred_at >= p_period_start
      AND fle.occurred_at < p_period_end
      AND NOT EXISTS (
          SELECT 1
          FROM public.merchant_settlement_items msi
          JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
          WHERE msi.ledger_entry_id = fle.id
            AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.financial_disputes fd
          WHERE fd.restaurant_id = p_restaurant_id
            AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
            AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
      )
      AND (
          fle.entity_type <> 'ORDER' OR EXISTS (
              SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
          )
      );

    SELECT
        COALESCE(SUM(
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
        ), 0)::BIGINT,
        v_item_count + COUNT(*)::INTEGER
    INTO v_cash_commission, v_item_count
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
      AND fle.occurred_at >= p_period_start
      AND fle.occurred_at < p_period_end
      AND NOT EXISTS (
          SELECT 1
          FROM public.merchant_settlement_items msi
          JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
          WHERE msi.ledger_entry_id = fle.id
            AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
      );

    v_computed_net := v_carried_in + v_online_net - v_refunds - v_cash_commission + v_adjustments;

    IF v_item_count = 0 AND v_carried_in = 0 THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'created', FALSE,
            'reason', 'NO_ACTIVITY'
        );
    END IF;

    v_expected_payout_date := public._compute_next_payout_date(v_settlement_date, v_schedule, v_weekday);

    IF v_computed_net < 0 THEN
        v_net_payable := 0;
        v_carried_out := v_computed_net;
        v_carry_reason := 'NEGATIVE_BALANCE_CARRIED_FORWARD';
        v_status := 'CALCULATED'::public.merchant_settlement_status_enum;
    ELSIF v_computed_net < v_min_payout THEN
        v_net_payable := 0;
        v_carried_out := v_computed_net;
        v_carry_reason := 'BELOW_MINIMUM_PAYOUT_THRESHOLD';
        v_status := 'CALCULATED'::public.merchant_settlement_status_enum;
    ELSE
        v_net_payable := v_computed_net;
        v_carried_out := 0;
        v_carry_reason := NULL;
        v_status := 'PENDING_APPROVAL'::public.merchant_settlement_status_enum;
    END IF;

    v_ref := 'SETV2-' || TO_CHAR(v_settlement_date, 'YYYYMMDD') || '-' || UPPER(SUBSTRING(p_restaurant_id FROM 1 FOR 12)) || '-' || SUBSTRING(gen_random_uuid()::text FROM 1 FOR 4);

    INSERT INTO public.merchant_settlements (
        restaurant_id, period_start, period_end, settlement_date, expected_payout_date,
        currency, gross_sales_tzs, platform_fees_tzs, refund_adjustments_tzs,
        dispute_adjustments_tzs, other_adjustments_tzs,
        carried_in_balance_tzs, carried_out_balance_tzs, cash_commission_tzs, carry_reason,
        net_payable_tzs, status, reference, settlement_engine
    ) VALUES (
        p_restaurant_id, p_period_start, p_period_end, v_settlement_date, v_expected_payout_date,
        'TZS', v_online_net, 0, v_refunds,
        0, v_adjustments,
        v_carried_in, v_carried_out, v_cash_commission, v_carry_reason,
        v_net_payable, v_status, v_ref, 'V2'
    )
    RETURNING id INTO v_settlement_id;

    FOR v_entry IN
        SELECT fle.*
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = p_restaurant_id
          AND fle.account_type IN (
              'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
              'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          )
          AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
          AND fle.occurred_at >= p_period_start
          AND fle.occurred_at < p_period_end
          AND NOT EXISTS (
              SELECT 1
              FROM public.merchant_settlement_items msi
              JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
              WHERE msi.ledger_entry_id = fle.id
                AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
          )
          AND (
              fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
              OR (
                  NOT EXISTS (
                      SELECT 1 FROM public.financial_disputes fd
                      WHERE fd.restaurant_id = p_restaurant_id
                        AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
                        AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
                  )
                  AND (
                      fle.entity_type <> 'ORDER' OR EXISTS (
                          SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
                      )
                  )
              )
          )
        ORDER BY fle.occurred_at ASC, fle.id ASC
    LOOP
        INSERT INTO public.merchant_settlement_items (
            settlement_id, ledger_entry_id, order_id, payment_id,
            entry_type, gross_tzs, fee_tzs, adjustment_tzs, net_tzs
        ) VALUES (
            v_settlement_id,
            v_entry.id,
            CASE WHEN v_entry.entity_type = 'ORDER' THEN v_entry.entity_id ELSE NULL END,
            v_entry.payment_id,
            v_entry.entry_type,
            CASE WHEN v_entry.account_type = 'RESTAURANT_PAYABLE' AND v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE 0 END,
            CASE WHEN v_entry.account_type = 'RESTAURANT_RECEIVABLE' AND v_entry.direction = 'DEBIT' THEN v_entry.amount_tzs ELSE 0 END,
            CASE
                WHEN v_entry.account_type = 'RESTAURANT_PAYABLE' AND v_entry.direction = 'DEBIT' THEN -v_entry.amount_tzs
                WHEN v_entry.account_type = 'RESTAURANT_RECEIVABLE' AND v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs
                ELSE 0
            END,
            CASE
                WHEN v_entry.account_type = 'RESTAURANT_PAYABLE' THEN
                    CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE -v_entry.amount_tzs END
                ELSE
                    CASE WHEN v_entry.direction = 'DEBIT' THEN -v_entry.amount_tzs ELSE v_entry.amount_tzs END
            END
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'created', TRUE,
        'settlement_id', v_settlement_id,
        'reference', v_ref,
        'status', v_status,
        'carried_in_balance_tzs', v_carried_in,
        'online_net_tzs', v_online_net,
        'refund_adjustments_tzs', v_refunds,
        'cash_commission_tzs', v_cash_commission,
        'other_adjustments_tzs', v_adjustments,
        'net_payable_tzs', v_net_payable,
        'carried_out_balance_tzs', v_carried_out,
        'carry_reason', v_carry_reason,
        'expected_payout_date', v_expected_payout_date
    );
END;
$$;

-- 7. _compute_daily_money_reconciliation (accounts for PROMOTION_* entries & excludes CASH snapshots from online payable check)
CREATE OR REPLACE FUNCTION public._compute_daily_money_reconciliation(p_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_day_start TIMESTAMPTZ := (p_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_day_end TIMESTAMPTZ := ((p_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');

    v_captured_payments_tzs BIGINT := 0;
    v_ledger_prov_debit_tzs BIGINT := 0;
    v_capture_diff_tzs BIGINT := 0;
    v_capture_orders JSONB := '[]'::jsonb;

    v_ledger_debits_tzs BIGINT := 0;
    v_ledger_credits_tzs BIGINT := 0;
    v_ledger_diff_tzs BIGINT := 0;
    v_ledger_orders JSONB := '[]'::jsonb;

    v_refunds_confirmed_tzs BIGINT := 0;
    v_refund_ledger_tzs BIGINT := 0;
    v_refund_diff_tzs BIGINT := 0;
    v_refund_orders JSONB := '[]'::jsonb;

    v_payable_created_ledger_tzs BIGINT := 0;
    v_payable_created_snapshots_tzs BIGINT := 0;
    v_payouts_table_tzs BIGINT := 0;
    v_payouts_ledger_tzs BIGINT := 0;
    v_payable_diff_tzs BIGINT := 0;
    v_payable_orders JSONB := '[]'::jsonb;

    v_lines JSONB;
    v_all_balanced BOOLEAN := TRUE;
    v_total_abs_diff BIGINT := 0;
BEGIN
    -- 1. CAPTURED PAYMENTS VS PROVIDER_RECEIVABLE DEBIT
    SELECT COALESCE(SUM(p.amount_tzs), 0)::BIGINT
    INTO v_captured_payments_tzs
    FROM public.payments p
    WHERE p.status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
      AND p.duplicate_of_payment_id IS NULL
      AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) >= v_day_start
      AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_ledger_prov_debit_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
      AND fle.direction = 'DEBIT'::public.financial_direction_enum
      AND fle.entry_type IN ('PAYMENT_COLLECTION'::public.financial_entry_type_enum, 'RESERVATION_DEPOSIT_HELD'::public.financial_entry_type_enum)
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_capture_diff_tzs := v_captured_payments_tzs - v_ledger_prov_debit_tzs;

    WITH day_payments AS (
        SELECT p.id AS payment_id, p.order_id, p.amount_tzs::BIGINT AS pay_tzs
        FROM public.payments p
        WHERE p.status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
          AND p.duplicate_of_payment_id IS NULL
          AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) >= v_day_start
          AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) < v_day_end
    ),
    day_ledger AS (
        SELECT fle.payment_id, MAX(CASE WHEN fle.entity_type = 'ORDER' THEN fle.entity_id ELSE NULL END) AS entity_order_id,
               SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
          AND fle.direction = 'DEBIT'::public.financial_direction_enum
          AND fle.entry_type IN ('PAYMENT_COLLECTION'::public.financial_entry_type_enum, 'RESERVATION_DEPOSIT_HELD'::public.financial_entry_type_enum)
          AND fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.payment_id
    ),
    mismatched AS (
        SELECT
            COALESCE(dp.payment_id, dl.payment_id) AS payment_id,
            COALESCE(dp.order_id, dl.entity_order_id) AS order_id,
            COALESCE(dp.pay_tzs, 0) AS expected_tzs,
            COALESCE(dl.led_tzs, 0) AS actual_tzs,
            COALESCE(dp.pay_tzs, 0) - COALESCE(dl.led_tzs, 0) AS diff_tzs
        FROM day_payments dp
        FULL OUTER JOIN day_ledger dl ON dl.payment_id = dp.payment_id
        WHERE COALESCE(dp.pay_tzs, 0) <> COALESCE(dl.led_tzs, 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'order_id', m.order_id,
            'order_number', o.order_number,
            'payment_id', m.payment_id,
            'expected_tzs', m.expected_tzs,
            'actual_tzs', m.actual_tzs,
            'difference_tzs', m.diff_tzs
        ) ORDER BY ABS(m.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_capture_orders
    FROM mismatched m
    LEFT JOIN public.orders o ON o.id = m.order_id;

    -- 2. LEDGER BALANCE: DEBITS = CREDITS FOR THE DAY
    SELECT
        COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)::BIGINT,
        COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)::BIGINT
    INTO v_ledger_debits_tzs, v_ledger_credits_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_ledger_diff_tzs := v_ledger_debits_tzs - v_ledger_credits_tzs;

    WITH batch_balance AS (
        SELECT
            fle.batch_id,
            MAX(CASE WHEN fle.entity_type = 'ORDER' THEN fle.entity_id ELSE p.order_id END) AS order_id,
            MAX(fle.payment_id) AS payment_id,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)::BIGINT AS debits_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)::BIGINT AS credits_tzs
        FROM public.financial_ledger_entries fle
        LEFT JOIN public.payments p ON p.id = fle.payment_id
        WHERE fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.batch_id
        HAVING COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)
            <> COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'batch_id', bb.batch_id,
            'order_id', bb.order_id,
            'order_number', o.order_number,
            'payment_id', bb.payment_id,
            'expected_tzs', bb.debits_tzs,
            'actual_tzs', bb.credits_tzs,
            'difference_tzs', bb.debits_tzs - bb.credits_tzs
        ) ORDER BY ABS(bb.debits_tzs - bb.credits_tzs) DESC
    ), '[]'::jsonb)
    INTO v_ledger_orders
    FROM batch_balance bb
    LEFT JOIN public.orders o ON o.id = bb.order_id;

    -- 3. REFUNDS CONFIRMED VS REFUND LEDGER ROWS
    SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)::BIGINT
    INTO v_refunds_confirmed_tzs
    FROM public.refund_requests rr
    WHERE rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
      AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) >= v_day_start
      AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_refund_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
      AND fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
      AND fle.direction = 'CREDIT'::public.financial_direction_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_refund_diff_tzs := v_refunds_confirmed_tzs - v_refund_ledger_tzs;

    WITH day_refunds AS (
        SELECT rr.id AS refund_id, rr.order_id, rr.payment_id,
               COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)::BIGINT AS ref_tzs
        FROM public.refund_requests rr
        WHERE rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
          AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) >= v_day_start
          AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) < v_day_end
    ),
    day_ref_ledger AS (
        SELECT fle.refund_id, MAX(fle.payment_id) AS payment_id,
               SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
          AND fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
          AND fle.direction = 'CREDIT'::public.financial_direction_enum
          AND fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.refund_id
    ),
    ref_mismatch AS (
        SELECT
            COALESCE(dr.refund_id, dl.refund_id) AS refund_id,
            dr.order_id,
            COALESCE(dr.payment_id, dl.payment_id) AS payment_id,
            COALESCE(dr.ref_tzs, 0) AS expected_tzs,
            COALESCE(dl.led_tzs, 0) AS actual_tzs,
            COALESCE(dr.ref_tzs, 0) - COALESCE(dl.led_tzs, 0) AS diff_tzs
        FROM day_refunds dr
        FULL OUTER JOIN day_ref_ledger dl ON dl.refund_id = dr.refund_id
        WHERE COALESCE(dr.ref_tzs, 0) <> COALESCE(dl.led_tzs, 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'refund_id', rm.refund_id,
            'order_id', rm.order_id,
            'order_number', o.order_number,
            'payment_id', rm.payment_id,
            'expected_tzs', rm.expected_tzs,
            'actual_tzs', rm.actual_tzs,
            'difference_tzs', rm.diff_tzs
        ) ORDER BY ABS(rm.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_refund_orders
    FROM ref_mismatch rm
    LEFT JOIN public.orders o ON o.id = rm.order_id;

    -- 4. RESTAURANT PAYABLE CREATED VS PAID OUT (online orders + platform-funded cash promos)
    SELECT (
        COALESCE(SUM(fle.amount_tzs) FILTER (
            WHERE fle.direction = 'CREDIT'::public.financial_direction_enum
              AND fle.entry_type IN (
                  'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                  'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum
              )
        ), 0)
        - COALESCE(SUM(fle.amount_tzs) FILTER (
            WHERE fle.direction = 'DEBIT'::public.financial_direction_enum
              AND fle.entry_type = 'PROMOTION_RESTAURANT_FUNDED'::public.financial_entry_type_enum
        ), 0)
    )::BIGINT
    INTO v_payable_created_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    SELECT COALESCE(SUM(
        CASE
            WHEN o.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum
                THEN ofs.restaurant_net_payable_tzs
            ELSE COALESCE(ofs.platform_funded_discount_tzs, 0)
        END
    ), 0)::BIGINT
    INTO v_payable_created_snapshots_tzs
    FROM public.order_financial_snapshots ofs
    JOIN public.orders o ON o.id = ofs.order_id
    WHERE ofs.created_at >= v_day_start
      AND ofs.created_at < v_day_end
      AND (o.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum OR o.cash_confirmed_at IS NOT NULL);

    SELECT COALESCE(SUM(mp.amount_tzs), 0)::BIGINT
    INTO v_payouts_table_tzs
    FROM public.merchant_payouts mp
    WHERE mp.status = 'SUCCESS'::public.merchant_payout_status_enum
      AND COALESCE(mp.completed_at, mp.requested_at) >= v_day_start
      AND COALESCE(mp.completed_at, mp.requested_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_payouts_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.direction = 'DEBIT'::public.financial_direction_enum
      AND fle.entry_type = 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_payable_diff_tzs := (v_payable_created_snapshots_tzs - v_payable_created_ledger_tzs)
                        + (v_payouts_table_tzs - v_payouts_ledger_tzs);

    WITH snap_rows AS (
        SELECT ofs.order_id,
               CASE
                   WHEN o.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum
                       THEN ofs.restaurant_net_payable_tzs::BIGINT
                   ELSE COALESCE(ofs.platform_funded_discount_tzs, 0)::BIGINT
               END AS snap_tzs
        FROM public.order_financial_snapshots ofs
        JOIN public.orders o ON o.id = ofs.order_id
        WHERE ofs.created_at >= v_day_start AND ofs.created_at < v_day_end
          AND (o.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum OR o.cash_confirmed_at IS NOT NULL)
    ),
    pay_led_rows AS (
        SELECT fle.entity_id AS order_id,
               (
                   COALESCE(SUM(fle.amount_tzs) FILTER (
                       WHERE fle.direction = 'CREDIT'::public.financial_direction_enum
                         AND fle.entry_type IN (
                             'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                             'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum
                         )
                   ), 0)
                   - COALESCE(SUM(fle.amount_tzs) FILTER (
                       WHERE fle.direction = 'DEBIT'::public.financial_direction_enum
                         AND fle.entry_type = 'PROMOTION_RESTAURANT_FUNDED'::public.financial_entry_type_enum
                   ), 0)
               )::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.entry_type IN (
              'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
              'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum,
              'PROMOTION_RESTAURANT_FUNDED'::public.financial_entry_type_enum
          )
          AND fle.occurred_at >= v_day_start AND fle.occurred_at < v_day_end
        GROUP BY fle.entity_id
    ),
    snap_mismatches AS (
        SELECT
            COALESCE(sr.order_id, pl.order_id) AS order_id,
            COALESCE(sr.snap_tzs, 0) AS expected_tzs,
            COALESCE(pl.led_tzs, 0) AS actual_tzs,
            COALESCE(sr.snap_tzs, 0) - COALESCE(pl.led_tzs, 0) AS diff_tzs
        FROM snap_rows sr
        FULL OUTER JOIN pay_led_rows pl ON pl.order_id = sr.order_id
        WHERE COALESCE(sr.snap_tzs, 0) <> COALESCE(pl.led_tzs, 0)
    ),
    payout_rows AS (
        SELECT mp.id AS payout_id, mp.amount_tzs::BIGINT AS pay_tzs
        FROM public.merchant_payouts mp
        WHERE mp.status = 'SUCCESS'::public.merchant_payout_status_enum
          AND COALESCE(mp.completed_at, mp.requested_at) >= v_day_start
          AND COALESCE(mp.completed_at, mp.requested_at) < v_day_end
    ),
    payout_led_rows AS (
        SELECT fle.payout_id, SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.direction = 'DEBIT'::public.financial_direction_enum
          AND fle.entry_type = 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
          AND fle.occurred_at >= v_day_start AND fle.occurred_at < v_day_end
        GROUP BY fle.payout_id
    ),
    payout_mismatches AS (
        SELECT
            COALESCE(pr.payout_id, pl.payout_id)::TEXT AS payout_id,
            COALESCE(pr.pay_tzs, 0) AS expected_tzs,
            COALESCE(pl.led_tzs, 0) AS actual_tzs,
            COALESCE(pr.pay_tzs, 0) - COALESCE(pl.led_tzs, 0) AS diff_tzs
        FROM payout_rows pr
        FULL OUTER JOIN payout_led_rows pl ON pl.payout_id = pr.payout_id
        WHERE COALESCE(pr.pay_tzs, 0) <> COALESCE(pl.led_tzs, 0)
    ),
    all_pay_mismatches AS (
        SELECT sm.order_id, o.order_number, NULL::TEXT AS payout_id, sm.expected_tzs, sm.actual_tzs, sm.diff_tzs
        FROM snap_mismatches sm
        LEFT JOIN public.orders o ON o.id = sm.order_id
        UNION ALL
        SELECT NULL::VARCHAR(80) AS order_id, NULL::VARCHAR(40) AS order_number, pm.payout_id, pm.expected_tzs, pm.actual_tzs, pm.diff_tzs
        FROM payout_mismatches pm
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'order_id', apm.order_id,
            'order_number', apm.order_number,
            'payout_id', apm.payout_id,
            'expected_tzs', apm.expected_tzs,
            'actual_tzs', apm.actual_tzs,
            'difference_tzs', apm.diff_tzs
        ) ORDER BY ABS(apm.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_payable_orders
    FROM all_pay_mismatches apm;

    v_all_balanced := (v_capture_diff_tzs = 0 AND jsonb_array_length(v_capture_orders) = 0)
                  AND (v_ledger_diff_tzs = 0 AND jsonb_array_length(v_ledger_orders) = 0)
                  AND (v_refund_diff_tzs = 0 AND jsonb_array_length(v_refund_orders) = 0)
                  AND (v_payable_diff_tzs = 0 AND jsonb_array_length(v_payable_orders) = 0);

    v_total_abs_diff := ABS(v_capture_diff_tzs) + ABS(v_ledger_diff_tzs) + ABS(v_refund_diff_tzs) + ABS(v_payable_diff_tzs);

    v_lines := jsonb_build_array(
        jsonb_build_object(
            'key', 'CAPTURE_VS_PROVIDER_RECEIVABLE',
            'label_en', 'Captured payments vs ledger PROVIDER_RECEIVABLE',
            'label_sw', 'Malipo yaliyopokelewa dhidi ya leja ya PROVIDER_RECEIVABLE',
            'expected_tzs', v_captured_payments_tzs,
            'actual_tzs', v_ledger_prov_debit_tzs,
            'difference_tzs', v_capture_diff_tzs,
            'status', CASE WHEN v_capture_diff_tzs = 0 AND jsonb_array_length(v_capture_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_capture_orders
        ),
        jsonb_build_object(
            'key', 'LEDGER_DEBITS_VS_CREDITS',
            'label_en', 'Ledger balance (Debits = Credits)',
            'label_sw', 'Mizania ya leja (Debits = Credits)',
            'expected_tzs', v_ledger_debits_tzs,
            'actual_tzs', v_ledger_credits_tzs,
            'difference_tzs', v_ledger_diff_tzs,
            'status', CASE WHEN v_ledger_diff_tzs = 0 AND jsonb_array_length(v_ledger_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_ledger_orders
        ),
        jsonb_build_object(
            'key', 'REFUNDS_CONFIRMED_VS_LEDGER',
            'label_en', 'Refunds confirmed vs refund ledger rows',
            'label_sw', 'Marejesho yaliyothibitishwa dhidi ya leja ya marejesho',
            'expected_tzs', v_refunds_confirmed_tzs,
            'actual_tzs', v_refund_ledger_tzs,
            'difference_tzs', v_refund_diff_tzs,
            'status', CASE WHEN v_refund_diff_tzs = 0 AND jsonb_array_length(v_refund_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_refund_orders
        ),
        jsonb_build_object(
            'key', 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT',
            'label_en', 'Restaurant payable created vs paid out',
            'label_sw', 'Mapato ya migahawa yaliyoundwa dhidi ya yaliyolipwa',
            'expected_tzs', v_payable_created_ledger_tzs,
            'actual_tzs', v_payouts_ledger_tzs,
            'payable_created_tzs', v_payable_created_ledger_tzs,
            'payable_snapshots_tzs', v_payable_created_snapshots_tzs,
            'paid_out_tzs', v_payouts_ledger_tzs,
            'payouts_table_tzs', v_payouts_table_tzs,
            'net_unpaid_delta_tzs', v_payable_created_ledger_tzs - v_payouts_ledger_tzs,
            'difference_tzs', v_payable_diff_tzs,
            'status', CASE WHEN v_payable_diff_tzs = 0 AND jsonb_array_length(v_payable_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_payable_orders
        )
    );

    RETURN jsonb_build_object(
        'reconciliation_date', p_date,
        'timezone', 'Africa/Dar_es_Salaam',
        'window_start', v_day_start,
        'window_end', v_day_end,
        'status', CASE WHEN v_all_balanced THEN 'OK' ELSE 'MISMATCH' END,
        'all_balanced', v_all_balanced,
        'total_discrepancy_tzs', v_total_abs_diff,
        'lines', v_lines
    );
END;
$$;
