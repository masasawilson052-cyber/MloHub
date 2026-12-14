-- Migration: 20261214000011_p4_3_receipts_preferences_and_refund_notifs.sql
-- Purpose: Prompt P4-3 — Customer payment preferences, gap-free transactional
--   receipt numbers (MLO-YYYY-NNNNNN), immutable payment_receipts table,
--   sub-transaction-safe receipt issuance in capture & cash confirm RPCs,
--   issue_missing_receipts_job cron, unified customer payments/refunds/receipts RPC,
--   and idempotent 4-step refund notifications.

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS platform_legal_name TEXT NOT NULL DEFAULT 'MloHub',
    ADD COLUMN IF NOT EXISTS platform_tin TEXT NULL;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS last_payment_method VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS last_payment_phone VARCHAR(30) NULL;

-- Transactional gap-free per-year receipt counter (NO PostgreSQL SEQUENCE!)
CREATE TABLE IF NOT EXISTS public.receipt_number_counters (
    receipt_year INTEGER PRIMARY KEY,
    last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

ALTER TABLE public.receipt_number_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receipt_number_counters FROM PUBLIC, anon, authenticated;

-- Failure log when receipt issuance fails inside subtransaction (never aborts payment)
CREATE TABLE IF NOT EXISTS public.receipt_issue_failures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id VARCHAR(80) NULL,
    order_id VARCHAR(80) NULL,
    error_message TEXT NOT NULL,
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.receipt_issue_failures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read receipt_issue_failures" ON public.receipt_issue_failures;
CREATE POLICY "Admins read receipt_issue_failures"
    ON public.receipt_issue_failures FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- Immutable customer payment receipts (customer payments & confirmed cash only; NO COMMISSION_SETTLEMENT)
CREATE TABLE IF NOT EXISTS public.payment_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number VARCHAR(30) NOT NULL UNIQUE,
    receipt_year INTEGER NOT NULL,
    payment_id VARCHAR(80) NULL UNIQUE REFERENCES public.payments(id),
    order_id VARCHAR(80) NULL UNIQUE REFERENCES public.orders(id),
    reservation_id VARCHAR(80) NULL REFERENCES public.reservations(id),
    custom_meal_request_id VARCHAR(80) NULL,
    customer_user_id UUID NOT NULL REFERENCES public.profiles(id),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id),
    restaurant_name TEXT NOT NULL,
    restaurant_tin TEXT NULL,
    platform_name TEXT NOT NULL DEFAULT 'MloHub',
    platform_tin TEXT NULL,
    items_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtotal_tzs BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_tzs >= 0),
    delivery_fee_tzs BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_tzs >= 0),
    service_fee_tzs BIGINT NOT NULL DEFAULT 0 CHECK (service_fee_tzs >= 0),
    total_tzs BIGINT NOT NULL CHECK (total_tzs >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'TZS' CHECK (currency = 'TZS'),
    payment_method VARCHAR(30) NOT NULL,
    masked_payer_phone VARCHAR(40) NULL,
    provider_reference TEXT NULL,
    is_tax_invoice BOOLEAN NOT NULL DEFAULT FALSE,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_customer ON public.payment_receipts (customer_user_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_restaurant ON public.payment_receipts (restaurant_id, issued_at DESC);

ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read own payment_receipts" ON public.payment_receipts;
CREATE POLICY "Customers read own payment_receipts"
    ON public.payment_receipts FOR SELECT TO authenticated
    USING (customer_user_id = auth.uid());

DROP POLICY IF EXISTS "Restaurant members read own restaurant receipts" ON public.payment_receipts;
CREATE POLICY "Restaurant members read own restaurant receipts"
    ON public.payment_receipts FOR SELECT TO authenticated
    USING (public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_ORDERS'));

DROP POLICY IF EXISTS "Admins read all payment_receipts" ON public.payment_receipts;
CREATE POLICY "Admins read all payment_receipts"
    ON public.payment_receipts FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- Append-only immutability trigger on payment_receipts
CREATE OR REPLACE FUNCTION public.prevent_payment_receipt_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'payment_receipts is immutable; UPDATE and DELETE are prohibited.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_payment_receipt_mutation ON public.payment_receipts;
CREATE TRIGGER trg_prevent_payment_receipt_mutation
    BEFORE UPDATE OR DELETE ON public.payment_receipts
    FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_receipt_mutation();

-- ============================================================================
-- 2. PHONE MASKING HELPER & LOCK-FIRST GAP-FREE RECEIPT ISSUER
-- ============================================================================

CREATE OR REPLACE FUNCTION public._mask_phone_for_receipt(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_digits TEXT := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
BEGIN
    IF length(v_digits) < 6 THEN
        RETURN NULL;
    END IF;
    IF left(v_digits, 3) = '255' AND length(v_digits) >= 12 THEN
        RETURN '+255 ' || substr(v_digits, 4, 3) || ' *** ' || right(v_digits, 3);
    END IF;
    RETURN left(v_digits, 3) || ' *** ' || right(v_digits, 3);
END;
$$;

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
    v_year INTEGER := EXTRACT(YEAR FROM (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_last BIGINT;
    v_next BIGINT;
    v_existing VARCHAR(30);
    v_receipt_no VARCHAR(30);
    v_payment RECORD;
    v_order RECORD;
    v_rest RECORD;
    v_plat_name TEXT := 'MloHub';
    v_plat_tin TEXT := NULL;
    v_items JSONB := '[]'::jsonb;
    v_target_order_id VARCHAR(80) := p_order_id;
    v_customer_id UUID;
    v_restaurant_id VARCHAR(80);
    v_subtotal BIGINT := 0;
    v_delivery BIGINT := 0;
    v_service BIGINT := 0;
    v_total BIGINT := 0;
    v_method VARCHAR(30) := 'UNKNOWN';
    v_phone TEXT := NULL;
    v_prov_ref TEXT := NULL;
    v_res_id VARCHAR(80) := NULL;
    v_cm_id VARCHAR(80) := NULL;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Internal receipt issuer requires service_role.';
    END IF;

    IF p_payment_id IS NULL AND p_order_id IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: Either p_payment_id or p_order_id is required.';
    END IF;

    -- Scope check: COMMISSION_SETTLEMENT never gets a customer receipt or consumes a number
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
    END IF;

    -- LOCK FIRST on the year's counter row BEFORE checking existing receipt!
    -- Serializes parallel confirmations of the same payment (webhook + I've paid) cleanly.
    INSERT INTO public.receipt_number_counters (receipt_year, last_number)
    VALUES (v_year, 0)
    ON CONFLICT (receipt_year) DO NOTHING;

    SELECT last_number INTO v_last
    FROM public.receipt_number_counters
    WHERE receipt_year = v_year
    FOR UPDATE;

    -- Re-check under counter lock: return existing receipt without incrementing counter
    SELECT receipt_number INTO v_existing
    FROM public.payment_receipts
    WHERE (p_payment_id IS NOT NULL AND payment_id = p_payment_id)
       OR (v_target_order_id IS NOT NULL AND order_id = v_target_order_id)
    LIMIT 1;

    IF v_existing IS NOT NULL THEN
        RETURN v_existing;
    END IF;

    -- Load order & items snapshot when linked to an order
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
        v_total := COALESCE(v_order.total_tzs, 0);

        IF p_payment_id IS NOT NULL THEN
            v_method := COALESCE(v_payment.method_code, v_payment.payment_method::TEXT, 'ONLINE');
            v_phone := v_payment.phone_number;
            v_prov_ref := COALESCE(v_payment.provider_transaction_id, v_payment.provider_reference, v_payment.merchant_reference);
        ELSE
            v_method := COALESCE(v_order.payment_method::TEXT, 'CASH');
            v_phone := v_order.customer_phone;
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
        -- Reservation deposit or custom meal payment without order_id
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
        COALESCE(NULLIF(trim(platform_legal_name), ''), 'MloHub'),
        NULLIF(trim(COALESCE(platform_tin, '')), '')
    INTO v_plat_name, v_plat_tin
    FROM public.platform_financial_settings
    LIMIT 1;

    -- Increment gap-free counter inside this transaction (rolls back on any error!)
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
        items_snapshot, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
        currency, payment_method, masked_payer_phone, provider_reference, is_tax_invoice
    ) VALUES (
        v_receipt_no, v_year,
        p_payment_id, v_target_order_id, v_res_id, v_cm_id,
        v_customer_id, v_restaurant_id,
        COALESCE(v_rest.name, 'Restaurant'), v_rest.tin_number,
        v_plat_name, v_plat_tin,
        v_items, v_subtotal, v_delivery, v_service, v_total,
        'TZS', v_method, public._mask_phone_for_receipt(v_phone), v_prov_ref, FALSE
    );

    RETURN v_receipt_no;
END;
$$;

REVOKE ALL ON FUNCTION public._issue_payment_receipt_internal(VARCHAR, VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._issue_payment_receipt_internal(VARCHAR, VARCHAR) TO service_role;

-- ============================================================================
-- 3. MISSING RECEIPTS RECOVERY JOB (DAILY CRON, UNSCHEDULE FIRST)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.issue_missing_receipts_job(
    p_since TIMESTAMPTZ DEFAULT (clock_timestamp() - INTERVAL '7 days')
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rec RECORD;
    v_issued INTEGER := 0;
    v_errors INTEGER := 0;
    v_no VARCHAR(30);
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    -- 1) Missing receipts for SUCCESS customer online payments
    FOR v_rec IN
        SELECT p.id AS payment_id, p.order_id
        FROM public.payments p
        WHERE p.status = 'SUCCESS'::public.payment_status_enum
          AND COALESCE(p.payment_type, 'ORDER_FULL') <> 'COMMISSION_SETTLEMENT'
          AND p.duplicate_of_payment_id IS NULL
          AND COALESCE(p.paid_at, p.updated_at) >= p_since
          AND NOT EXISTS (SELECT 1 FROM public.payment_receipts pr WHERE pr.payment_id = p.id)
          AND (p.order_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.payment_receipts pr WHERE pr.order_id = p.order_id))
        ORDER BY COALESCE(p.paid_at, p.created_at) ASC
        LIMIT 100
    LOOP
        BEGIN
            v_no := public._issue_payment_receipt_internal(v_rec.payment_id, v_rec.order_id);
            IF v_no IS NOT NULL THEN
                v_issued := v_issued + 1;
                UPDATE public.receipt_issue_failures
                SET resolved_at = clock_timestamp()
                WHERE payment_id = v_rec.payment_id AND resolved_at IS NULL;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_errors := v_errors + 1;
        END;
    END LOOP;

    -- 2) Missing receipts for confirmed cash orders
    FOR v_rec IN
        SELECT o.id AS order_id
        FROM public.orders o
        WHERE o.payment_method = 'CASH'::public.payment_method_enum
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.cash_confirmed_at IS NOT NULL
          AND o.cash_confirmed_at >= p_since
          AND NOT EXISTS (SELECT 1 FROM public.payment_receipts pr WHERE pr.order_id = o.id)
        ORDER BY o.cash_confirmed_at ASC
        LIMIT 100
    LOOP
        BEGIN
            v_no := public._issue_payment_receipt_internal(NULL, v_rec.order_id);
            IF v_no IS NOT NULL THEN
                v_issued := v_issued + 1;
                UPDATE public.receipt_issue_failures
                SET resolved_at = clock_timestamp()
                WHERE order_id = v_rec.order_id AND resolved_at IS NULL;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_errors := v_errors + 1;
        END;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'issued_count', v_issued, 'error_count', v_errors);
END;
$$;

REVOKE ALL ON FUNCTION public.issue_missing_receipts_job(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_missing_receipts_job(TIMESTAMPTZ) TO service_role;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'mlohub_daily_issue_missing_receipts';

        PERFORM cron.schedule(
            'mlohub_daily_issue_missing_receipts',
            '15 1 * * *',
            'SELECT public.issue_missing_receipts_job();'
        );
    END IF;
END;
$$;

-- ============================================================================
-- 4. RECREATE finalize_payment_capture_rpc, confirm_cash_received_secure,
--    admin_resolve_cash_mismatch_secure WITH SUBTRANSACTION-SAFE RECEIPT ISSUANCE
-- ============================================================================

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
    v_commission_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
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

    -- Case 0: COMMISSION_SETTLEMENT (NO customer receipt, does not consume receipt numbers)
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
        v_authoritative_total := v_order.total_tzs;

        SELECT bps, policy_id, reason
        INTO v_commission_bps, v_policy_id, v_commission_reason
        FROM public.resolve_commission_bps(v_order.restaurant_id, v_order.dining_option, v_order.created_at);

        v_commission_bps := COALESCE(v_commission_bps, 800);
        v_commission_reason := COALESCE(v_commission_reason, 'DEFAULT');
        v_commission_tzs := (v_food_tzs * v_commission_bps + 5000) / 10000;
        v_net_payable_tzs := v_food_tzs - v_commission_tzs + v_delivery_fee_tzs;

        IF v_authoritative_total <> p_captured_amount_tzs THEN
            RAISE EXCEPTION 'Authoritative order total % does not match captured amount %',
                v_authoritative_total, p_captured_amount_tzs;
        END IF;

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order.id, v_order.restaurant_id, v_payment.id, v_food_tzs,
            v_service_fee_tzs, v_delivery_fee_tzs, 0,
            v_commission_tzs, v_net_payable_tzs, v_policy_id,
            v_commission_bps, 'TZS', v_commission_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES ('PAYMENT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, amount_tzs, direction, account_type, reference_type, reference_id,
            description, idempotency_key
        ) VALUES (
            v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
            v_payment.id, p_captured_amount_tzs, 'DEBIT', 'PROVIDER_RECEIVABLE', 'ORDER_PAYMENT', v_order.order_number,
            'Customer payment collected via payment gateway', p_idempotency_key || '_debit_prov'
        ), (
            v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
            v_payment.id, v_net_payable_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'ORDER_PAYMENT', v_order.order_number,
            'Merchant payable entitlement for order food and delivery', p_idempotency_key || '_credit_rest'
        ), (
            v_batch_id, 'PLATFORM_COMMISSION', 'ORDER', v_order.id, v_order.restaurant_id, v_payment.user_id,
            v_payment.id, (v_commission_tzs + v_service_fee_tzs), 'CREDIT', 'PLATFORM_REVENUE', 'ORDER_PAYMENT', v_order.order_number,
            'Platform commission and customer service fee revenue', p_idempotency_key || '_credit_plat'
        );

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

    -- Issue customer receipt in its own subtransaction: receipt error NEVER aborts payment capture!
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

REVOKE ALL ON FUNCTION public.finalize_payment_capture_rpc(VARCHAR, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payment_capture_rpc(VARCHAR, TEXT, TEXT, BIGINT, TEXT) TO service_role;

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
        'batch_id', v_batch_id, 'receipt_number', v_receipt_no
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cash_received_secure(VARCHAR, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_cash_received_secure(VARCHAR, BIGINT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_resolve_cash_mismatch_secure(
    p_order_id VARCHAR(80),
    p_collected_amount_tzs BIGINT,
    p_note TEXT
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
    v_receivable_due BIGINT := 0;
    v_batch_id UUID := NULL;
    v_dispute_status public.financial_dispute_status_enum;
    v_receipt_no VARCHAR(30) := NULL;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_collected_amount_tzs IS NULL OR p_collected_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Collected amount must be non-negative.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Resolution note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id; END IF;
    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN RAISE EXCEPTION '500 Internal Error: Missing snapshot for cash order %.', v_order.id; END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum, v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee (admin resolved) for ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'admin_resolved_by', v_uid, 'cash_collected_tzs', p_collected_amount_tzs)
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        payment_status = 'SUCCESS'::public.payment_status_enum,
        cash_collected_tzs = p_collected_amount_tzs,
        cash_confirmed_at = COALESCE(cash_confirmed_at, clock_timestamp()),
        cash_confirmed_by = COALESCE(cash_confirmed_by, v_uid),
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    v_dispute_status := CASE
        WHEN p_collected_amount_tzs = v_order.total_tzs
            THEN 'RESOLVED_RESTAURANT'::public.financial_dispute_status_enum
        ELSE 'RESOLVED_PLATFORM'::public.financial_dispute_status_enum
    END;

    UPDATE public.financial_disputes
    SET status = v_dispute_status,
        resolution = trim(p_note),
        assigned_admin = COALESCE(assigned_admin, v_uid),
        resolved_at = clock_timestamp()
    WHERE entity_type = 'ORDER'
      AND entity_id = v_order.id
      AND reason_code = 'CASH_AMOUNT_MISMATCH'
      AND status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'RESOLVE_CASH_MISMATCH', 'ORDER', v_order.id,
        jsonb_build_object('collected_amount_tzs', p_collected_amount_tzs, 'dispute_status', v_dispute_status, 'note', trim(p_note))
    );

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(NULL, v_order.id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (NULL, v_order.id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', TRUE, 'order_id', v_order.id, 'dispute_status', v_dispute_status,
        'cash_collected_tzs', p_collected_amount_tzs, 'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id, 'receipt_number', v_receipt_no
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 5. CUSTOMER RECEIPT, PAYMENTS HISTORY & PAYMENT PREFERENCE RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_customer_receipt(
    p_order_id VARCHAR(80) DEFAULT NULL,
    p_payment_id VARCHAR(80) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rec RECORD;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_rec
    FROM public.payment_receipts pr
    WHERE (p_payment_id IS NOT NULL AND pr.payment_id = p_payment_id)
       OR (p_order_id IS NOT NULL AND pr.order_id = p_order_id)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE, 'receipt', NULL);
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role'
       AND v_rec.customer_user_id <> v_uid
       AND NOT public.is_admin(v_uid)
       AND NOT public.has_restaurant_permission(v_uid, v_rec.restaurant_id, 'VIEW_ORDERS') THEN
        RAISE EXCEPTION '403 Forbidden: Access denied to this receipt.';
    END IF;

    RETURN jsonb_build_object('found', TRUE, 'receipt', to_jsonb(v_rec));
END;
$$;

CREATE OR REPLACE FUNCTION public.save_customer_payment_preference_secure(
    p_method TEXT,
    p_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    UPDATE public.profiles
    SET last_payment_method = NULLIF(trim(COALESCE(p_method, '')), ''),
        last_payment_phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
        updated_at = clock_timestamp()
    WHERE id = v_uid;

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_payments_history(
    p_filter TEXT DEFAULT 'ALL',
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_payments JSONB;
    v_refunds JSONB;
    v_receipts JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.created_at DESC), '[]'::jsonb)
    INTO v_payments
    FROM (
        SELECT
            pay.id, pay.order_id, pay.restaurant_id, r.name AS restaurant_name,
            pay.amount_tzs, pay.payment_method::TEXT AS payment_method, pay.method_code,
            pay.status::TEXT AS status, pay.provider, pay.provider_reference,
            public._mask_phone_for_receipt(pay.phone_number) AS masked_phone,
            pay.failure_reason, pay.created_at, pay.paid_at,
            pr.receipt_number
        FROM public.payments pay
        LEFT JOIN public.restaurants r ON r.id = pay.restaurant_id
        LEFT JOIN public.payment_receipts pr ON pr.payment_id = pay.id
        WHERE pay.user_id = v_uid
          AND COALESCE(pay.payment_type, 'ORDER_FULL') <> 'COMMISSION_SETTLEMENT'
          AND (
              p_filter = 'ALL'
              OR (p_filter = 'SUCCESS' AND pay.status = 'SUCCESS')
              OR (p_filter = 'PENDING' AND pay.status = 'PENDING')
              OR (p_filter = 'FAILED' AND pay.status IN ('FAILED', 'CANCELLED'))
              OR (p_filter = 'RECEIPTS' AND pr.receipt_number IS NOT NULL)
          )
        ORDER BY pay.created_at DESC
        LIMIT v_limit OFFSET v_offset
    ) p;

    SELECT COALESCE(jsonb_agg(row_to_json(rf) ORDER BY rf.requested_at DESC), '[]'::jsonb)
    INTO v_refunds
    FROM (
        SELECT
            rr.id, rr.order_id, rr.payment_id, rr.restaurant_id, r.name AS restaurant_name,
            COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs) AS amount_tzs,
            rr.status::TEXT AS status, rr.reason_code, rr.requested_at,
            rr.reviewed_at AS approved_at, rr.sent_to_provider_at, rr.confirmed_by_provider_at,
            rr.provider_refund_reference, rr.expected_arrival_hours,
            public._mask_phone_for_receipt(COALESCE(rr.alt_payout_phone, pay.phone_number)) AS masked_phone,
            COALESCE(pay.method_code, pay.payment_method::TEXT) AS payment_method
        FROM public.refund_requests rr
        LEFT JOIN public.restaurants r ON r.id = rr.restaurant_id
        LEFT JOIN public.payments pay ON pay.id = rr.payment_id
        WHERE rr.customer_user_id = v_uid
        ORDER BY rr.requested_at DESC
        LIMIT v_limit OFFSET v_offset
    ) rf;

    SELECT COALESCE(jsonb_agg(to_jsonb(pr) ORDER BY pr.issued_at DESC), '[]'::jsonb)
    INTO v_receipts
    FROM public.payment_receipts pr
    WHERE pr.customer_user_id = v_uid
    LIMIT v_limit OFFSET v_offset;

    RETURN jsonb_build_object(
        'payments', v_payments,
        'refunds', v_refunds,
        'receipts', v_receipts
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_customer_receipt(VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_receipt(VARCHAR, VARCHAR) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.save_customer_payment_preference_secure(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_customer_payment_preference_secure(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_customer_payments_history(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_payments_history(TEXT, INTEGER, INTEGER) TO authenticated;

-- ============================================================================
-- 6. IDEMPOTENT 4-STEP REFUND CUSTOMER NOTIFICATIONS (NO DUPLICATES)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_customer_refund_step_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_amt BIGINT := COALESCE(NEW.approved_amount_tzs, NEW.requested_amount_tzs, 0);
    v_phone TEXT;
    v_masked TEXT;
    v_key VARCHAR(180) := 'refund_step:' || NEW.id::TEXT || ':' || NEW.status::TEXT;
    v_event public.notification_event_type_enum;
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    IF NEW.status NOT IN (
        'REQUESTED'::public.refund_status_enum,
        'APPROVED'::public.refund_status_enum,
        'PROVIDER_PROCESSING'::public.refund_status_enum,
        'REFUNDED'::public.refund_status_enum,
        'PARTIALLY_REFUNDED'::public.refund_status_enum
    ) THEN
        RETURN NEW;
    END IF;

    -- Do not duplicate confirm_refund_webhook_rpc's existing refund_confirmed:<id> outbox notification
    IF NEW.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
       AND EXISTS (
           SELECT 1 FROM public.notification_event_outbox
           WHERE idempotency_key = 'refund_confirmed:' || NEW.id::TEXT
       ) THEN
        RETURN NEW;
    END IF;

    SELECT COALESCE(NEW.alt_payout_phone, p.phone_number)
    INTO v_phone
    FROM public.payments p
    WHERE p.id = NEW.payment_id;
    v_masked := COALESCE(public._mask_phone_for_receipt(v_phone), 'your number');

    IF NEW.status = 'REQUESTED'::public.refund_status_enum THEN
        v_event := 'REFUND_REQUESTED'::public.notification_event_type_enum;
        v_title_en := 'Refund requested';
        v_title_sw := 'Ombi la marejesho limepokelewa';
        v_body_en := 'Your refund request for TZS ' || v_amt::TEXT || ' to ' || v_masked || ' has been received.';
        v_body_sw := 'Ombi lako la marejesho ya TZS ' || v_amt::TEXT || ' kwenda ' || v_masked || ' limepokelewa.';
    ELSIF NEW.status = 'APPROVED'::public.refund_status_enum THEN
        v_event := 'REFUND_REQUESTED'::public.notification_event_type_enum;
        v_title_en := 'Refund approved';
        v_title_sw := 'Marejesho yameidhinishwa';
        v_body_en := 'Your refund of TZS ' || v_amt::TEXT || ' to ' || v_masked || ' has been approved and will be sent shortly.';
        v_body_sw := 'Marejesho yako ya TZS ' || v_amt::TEXT || ' kwenda ' || v_masked || ' yameidhinishwa na yatatumwa hivi karibuni.';
    ELSIF NEW.status = 'PROVIDER_PROCESSING'::public.refund_status_enum THEN
        v_event := 'REFUND_PROCESSED'::public.notification_event_type_enum;
        v_title_en := 'Refund sent to mobile money';
        v_title_sw := 'Marejesho yametumwa kwenye simu';
        v_body_en := 'TZS ' || v_amt::TEXT || ' has been sent to ' || v_masked || '. Waiting for provider confirmation.';
        v_body_sw := 'TZS ' || v_amt::TEXT || ' yametumwa kwenda ' || v_masked || '. Tunasubiri uthibitisho wa mtandao.';
    ELSE
        v_event := 'REFUND_PROCESSED'::public.notification_event_type_enum;
        v_title_en := 'Refund received';
        v_title_sw := 'Marejesho yamekamilika';
        v_body_en := 'TZS ' || v_amt::TEXT || ' has been refunded to ' || v_masked || '.';
        v_body_sw := 'TZS ' || v_amt::TEXT || ' yamerudishwa kwenda ' || v_masked || '.';
    END IF;

    INSERT INTO public.notification_event_outbox (
        event_type, aggregate_type, aggregate_id,
        payload, idempotency_key, priority, communication_class
    ) VALUES (
        v_event, 'REFUND', NEW.id::TEXT,
        jsonb_build_object(
            'refund_id', NEW.id,
            'order_id', NEW.order_id,
            'recipient_user_id', NEW.customer_user_id,
            'status', NEW.status::TEXT,
            'amount_tzs', v_amt,
            'masked_phone', v_masked,
            'title_en', v_title_en,
            'title_sw', v_title_sw,
            'body_en', v_body_en,
            'body_sw', v_body_sw
        ),
        v_key,
        'NORMAL'::public.notification_priority_enum,
        'TRANSACTIONAL'::public.communication_class_enum
    ) ON CONFLICT (idempotency_key) DO NOTHING;

    IF FOUND THEN
        INSERT INTO public.notifications (
            user_id, type, category,
            title_en, title_sw, message_en, message_sw,
            order_id, restaurant_id, action_type, data
        ) VALUES (
            NEW.customer_user_id, 'REFUND_' || NEW.status::TEXT, 'ORDER',
            v_title_en, v_title_sw, v_body_en, v_body_sw,
            NEW.order_id, NEW.restaurant_id, 'OPEN_ORDER',
            jsonb_build_object('refund_id', NEW.id, 'status', NEW.status::TEXT, 'amount_tzs', v_amt, 'masked_phone', v_masked)
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_refund_step ON public.refund_requests;
CREATE TRIGGER trg_notify_customer_refund_step
    AFTER INSERT OR UPDATE OF status ON public.refund_requests
    FOR EACH ROW EXECUTE FUNCTION public.notify_customer_refund_step_trigger();
