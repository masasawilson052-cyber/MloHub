-- Migration: 20261214000007_p4_2_cash_on_delivery.sql
-- Purpose: Prompt P4-2 (Core Cash on Delivery)
--   1. Platform switches (all OFF by default), restaurant eligibility/debt suspension,
--      branch opt-in + agreement, orders cash columns, customer_cash_incidents table.
--   2. check_cash_eligibility (requires Settlement V2, uses profiles.is_phone_verified).
--   3. Recreate create_order_secure (9-arg with p_payment_method DEFAULT NULL;
--      FOR UPDATE lock on profiles; writes order_financial_snapshots at order creation;
--      emits ORDER_CREATED to notification_event_outbox; never auto-accepts).
--   4. confirm_cash_received_secure, admin_resolve_cash_mismatch_secure,
--      cancel_cash_order_by_customer_secure, admin_waive_cash_incident_secure.
--   5. Recreate finalize_payment_capture_rpc (+ Case 0 COMMISSION_SETTLEMENT:
--      skips order/reservation logic, credits RESTAURANT_RECEIVABLE up to owed,
--      excess to RESTAURANT_PAYABLE, auto-re-enables cash when below limit).
--   6. Admin/owner cash settings & get_admin_cash_report (daily, per-restaurant,
--      receivables ageing 0-7/8-14/15-30/30+ days, refused/no-show list).

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS cash_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cash_service_fee_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS cash_auto_eligible_min_orders INTEGER NOT NULL DEFAULT 20 CHECK (cash_auto_eligible_min_orders >= 0),
    ADD COLUMN IF NOT EXISTS cash_max_order_tzs BIGINT NOT NULL DEFAULT 50000 CHECK (cash_max_order_tzs > 0),
    ADD COLUMN IF NOT EXISTS cash_max_owed_tzs BIGINT NOT NULL DEFAULT 100000 CHECK (cash_max_owed_tzs > 0),
    ADD COLUMN IF NOT EXISTS cash_max_owed_days INTEGER NOT NULL DEFAULT 14 CHECK (cash_max_owed_days >= 1),
    ADD COLUMN IF NOT EXISTS cash_customer_block_threshold INTEGER NOT NULL DEFAULT 2 CHECK (cash_customer_block_threshold >= 1),
    ADD COLUMN IF NOT EXISTS cash_customer_block_window_days INTEGER NOT NULL DEFAULT 60 CHECK (cash_customer_block_window_days >= 1);

ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS cash_approved_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cash_suspended_for_debt BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cash_suspended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cash_debt_warning_sent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cash_agreement_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cash_agreement_accepted_by UUID REFERENCES auth.users(id);

ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS cash_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS payment_method public.payment_method_enum NULL,
    ADD COLUMN IF NOT EXISTS cash_collected_tzs BIGINT NULL CHECK (cash_collected_tzs IS NULL OR cash_collected_tzs >= 0),
    ADD COLUMN IF NOT EXISTS cash_confirmed_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS cash_confirmed_by UUID NULL REFERENCES auth.users(id);

CREATE INDEX IF NOT EXISTS idx_orders_open_cash_user
    ON public.orders (user_id)
    WHERE payment_method = 'CASH'::public.payment_method_enum
      AND status NOT IN ('COMPLETED'::public.order_status_enum, 'CANCELLED'::public.order_status_enum);

-- Extend cancellation_reason_code CHECK with CUSTOMER_REFUSED & CUSTOMER_NOT_REACHABLE
ALTER TABLE public.orders
    DROP CONSTRAINT IF EXISTS orders_cancellation_reason_code_check;

ALTER TABLE public.orders
    ADD CONSTRAINT orders_cancellation_reason_code_check
    CHECK (
        cancellation_reason_code IS NULL OR cancellation_reason_code IN (
            'ITEM_SOLD_OUT',
            'KITCHEN_TOO_BUSY',
            'CLOSING_SOON',
            'OUTSIDE_DELIVERY_AREA',
            'CANNOT_FULFIL_NOTE',
            'CUSTOMER_REQUEST',
            'PAYMENT_TIMEOUT',
            'ACCEPT_TIMEOUT',
            'CUSTOMER_REFUSED',
            'CUSTOMER_NOT_REACHABLE',
            'ADMIN',
            'OTHER'
        )
    );

-- Customer cash refused / no-show incidents
CREATE TABLE IF NOT EXISTS public.customer_cash_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id VARCHAR(80) NOT NULL UNIQUE REFERENCES public.orders(id),
    customer_user_id UUID NOT NULL REFERENCES public.profiles(id),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id),
    reason_code VARCHAR(40) NOT NULL CHECK (reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE')),
    note TEXT NOT NULL CHECK (length(trim(note)) >= 5),
    reported_by UUID NOT NULL REFERENCES auth.users(id),
    reported_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    admin_reviewed_at TIMESTAMPTZ NULL,
    admin_reviewed_by UUID NULL REFERENCES auth.users(id),
    admin_waived BOOLEAN NOT NULL DEFAULT FALSE,
    admin_note TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_cash_incidents_customer
    ON public.customer_cash_incidents (customer_user_id, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_incidents_restaurant
    ON public.customer_cash_incidents (restaurant_id, reported_at DESC);

ALTER TABLE public.customer_cash_incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage customer_cash_incidents" ON public.customer_cash_incidents;
CREATE POLICY "Admins manage customer_cash_incidents"
    ON public.customer_cash_incidents
    FOR ALL
    TO authenticated
    USING (public.is_admin(auth.uid()))
    WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Customers read own cash incidents" ON public.customer_cash_incidents;
CREATE POLICY "Customers read own cash incidents"
    ON public.customer_cash_incidents
    FOR SELECT
    TO authenticated
    USING (customer_user_id = auth.uid());

DROP POLICY IF EXISTS "Restaurant members read own restaurant cash incidents" ON public.customer_cash_incidents;
CREATE POLICY "Restaurant members read own restaurant cash incidents"
    ON public.customer_cash_incidents
    FOR SELECT
    TO authenticated
    USING (public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_ORDERS'));

-- ============================================================================
-- 2. INTERNAL HELPER: EVALUATE RESTAURANT CASH DEBT LIMIT (AUTO-SUSPEND / RE-ENABLE)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._evaluate_restaurant_cash_debt_limit(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_max_owed BIGINT := 100000;
    v_max_days INTEGER := 14;
    v_owed BIGINT := 0;
    v_oldest_unpaid TIMESTAMPTZ := NULL;
    v_oldest_days INTEGER := 0;
    v_rest RECORD;
    v_should_suspend BOOLEAN := FALSE;
    v_near_limit BOOLEAN := FALSE;
BEGIN
    SELECT COALESCE(cash_max_owed_tzs, 100000), COALESCE(cash_max_owed_days, 14)
    INTO v_max_owed, v_max_days
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT id, owner_id, name, cash_suspended_for_debt, cash_debt_warning_sent_at
    INTO v_rest
    FROM public.restaurants
    WHERE id = p_restaurant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE);
    END IF;

    -- Current unsettled RESTAURANT_RECEIVABLE net (DEBIT - CREDIT)
    SELECT
        GREATEST(0, COALESCE(SUM(
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
        ), 0))::BIGINT,
        MIN(fle.occurred_at) FILTER (WHERE fle.direction = 'DEBIT')
    INTO v_owed, v_oldest_unpaid
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
      AND NOT EXISTS (
          SELECT 1
          FROM public.merchant_settlement_items msi
          JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
          WHERE msi.ledger_entry_id = fle.id
            AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
      );

    -- Also include negative carried_out_balance_tzs from latest settlement
    SELECT v_owed + GREATEST(0, -COALESCE((
        SELECT ms.carried_out_balance_tzs
        FROM public.merchant_settlements ms
        WHERE ms.restaurant_id = p_restaurant_id
          AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
        ORDER BY ms.period_end DESC, ms.created_at DESC
        LIMIT 1
    ), 0))
    INTO v_owed;

    IF v_owed > 0 AND v_oldest_unpaid IS NOT NULL THEN
        v_oldest_days := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_oldest_unpaid)) / 86400.0)::INTEGER);
    END IF;

    v_should_suspend := (v_owed >= v_max_owed) OR (v_owed > 0 AND v_oldest_days >= v_max_days);
    v_near_limit := (NOT v_should_suspend) AND (v_owed >= ((v_max_owed * 80) / 100));

    IF v_should_suspend AND NOT v_rest.cash_suspended_for_debt THEN
        UPDATE public.restaurants
        SET cash_suspended_for_debt = TRUE,
            cash_suspended_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE id = p_restaurant_id;

        IF v_rest.owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data
            ) VALUES (
                v_rest.owner_id,
                'CASH_SUSPENDED_DEBT_LIMIT',
                'SYSTEM',
                'Cash orders paused — commission limit reached',
                'Oda za taslimu zimesitishwa — kikomo cha deni kimefikiwa',
                'Cash on delivery has been paused for ' || v_rest.name || ' because you owe TZS ' || v_owed::TEXT || '. Tap Pay MloHub now in Money to turn cash back on.',
                'Malipo ya taslimu yamesitishwa kwa ' || v_rest.name || ' kwa sababu unadaiwa TZS ' || v_owed::TEXT || '. Bonyeza Lipa MloHub sasa kwenye Mapato kuwasha tena.',
                p_restaurant_id,
                'OPEN_EARNINGS',
                jsonb_build_object('owed_tzs', v_owed, 'max_owed_tzs', v_max_owed, 'oldest_days', v_oldest_days)
            );
        END IF;
    ELSIF (NOT v_should_suspend) AND v_rest.cash_suspended_for_debt THEN
        UPDATE public.restaurants
        SET cash_suspended_for_debt = FALSE,
            cash_suspended_at = NULL,
            cash_debt_warning_sent_at = NULL,
            updated_at = clock_timestamp()
        WHERE id = p_restaurant_id;

        IF v_rest.owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data
            ) VALUES (
                v_rest.owner_id,
                'CASH_REENABLED',
                'SYSTEM',
                'Cash orders are back on',
                'Oda za taslimu zimewashwa tena',
                'Your MloHub commission balance is settled. Cash on delivery is active again for ' || v_rest.name || '.',
                'Salio lako la kamisheni ya MloHub limelipwa. Malipo ya taslimu yamewashwa tena kwa ' || v_rest.name || '.',
                p_restaurant_id,
                'OPEN_EARNINGS',
                jsonb_build_object('owed_tzs', v_owed)
            );
        END IF;
    ELSIF v_near_limit AND (v_rest.cash_debt_warning_sent_at IS NULL OR v_rest.cash_debt_warning_sent_at < clock_timestamp() - INTERVAL '24 hours') THEN
        UPDATE public.restaurants
        SET cash_debt_warning_sent_at = clock_timestamp()
        WHERE id = p_restaurant_id;

        IF v_rest.owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data
            ) VALUES (
                v_rest.owner_id,
                'CASH_DEBT_LIMIT_WARNING',
                'SYSTEM',
                'Cash commission balance nearing limit',
                'Deni la kamisheni linakaribia kikomo',
                'You currently owe MloHub TZS ' || v_owed::TEXT || ' (limit TZS ' || v_max_owed::TEXT || '). Pay MloHub now to keep cash orders active.',
                'Kwa sasa unadaiwa na MloHub TZS ' || v_owed::TEXT || ' (kikomo TZS ' || v_max_owed::TEXT || '). Lipa MloHub sasa ili oda za taslimu ziendelee.',
                p_restaurant_id,
                'OPEN_EARNINGS',
                jsonb_build_object('owed_tzs', v_owed, 'max_owed_tzs', v_max_owed)
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'owed_tzs', v_owed,
        'oldest_days', v_oldest_days,
        'suspended', v_should_suspend
    );
END;
$$;

REVOKE ALL ON FUNCTION public._evaluate_restaurant_cash_debt_limit(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._evaluate_restaurant_cash_debt_limit(VARCHAR) TO service_role;

-- ============================================================================
-- 3. CUSTOMER + RESTAURANT + BRANCH CASH ELIGIBILITY RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_cash_eligibility(
    p_branch_id UUID,
    p_total_tzs BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ops RECORD;
    v_engine TEXT := 'V1';
    v_branch RECORD;
    v_rest RECORD;
    v_profile RECORD;
    v_completed_online INTEGER := 0;
    v_open_disputes INTEGER := 0;
    v_open_cash_orders INTEGER := 0;
    v_incidents_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'UNAUTHENTICATED', 'customer_blocked', FALSE);
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') INTO v_engine
    FROM public.platform_financial_settings LIMIT 1;

    IF COALESCE(v_engine, 'V1') <> 'V2' THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'SETTLEMENT_V2_REQUIRED', 'customer_blocked', FALSE);
    END IF;

    SELECT
        COALESCE(cash_enabled, FALSE) AS cash_enabled,
        COALESCE(cash_service_fee_enabled, TRUE) AS cash_service_fee_enabled,
        COALESCE(cash_auto_eligible_min_orders, 20) AS min_orders,
        COALESCE(cash_max_order_tzs, 50000) AS max_order_tzs,
        COALESCE(cash_customer_block_threshold, 2) AS block_threshold,
        COALESCE(cash_customer_block_window_days, 60) AS block_window_days
    INTO v_ops
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT COALESCE(v_ops.cash_enabled, FALSE) THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'PLATFORM_CASH_DISABLED', 'customer_blocked', FALSE);
    END IF;

    SELECT id, restaurant_id, is_active, COALESCE(cash_enabled, FALSE) AS branch_cash_enabled
    INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'BRANCH_NOT_FOUND', 'customer_blocked', FALSE);
    END IF;

    IF NOT v_branch.branch_cash_enabled THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'BRANCH_CASH_DISABLED', 'customer_blocked', FALSE);
    END IF;

    SELECT
        id,
        COALESCE(cash_approved_by_admin, FALSE) AS cash_approved_by_admin,
        COALESCE(cash_suspended_for_debt, FALSE) AS cash_suspended_for_debt
    INTO v_rest
    FROM public.restaurants
    WHERE id = v_branch.restaurant_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_NOT_FOUND', 'customer_blocked', FALSE);
    END IF;

    IF v_rest.cash_suspended_for_debt THEN
        RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_DEBT_LIMIT', 'customer_blocked', FALSE);
    END IF;

    -- Restaurant eligibility: admin approved OR >= N completed online orders with 0 open disputes
    IF NOT v_rest.cash_approved_by_admin THEN
        SELECT COUNT(*)::INTEGER INTO v_open_disputes
        FROM public.financial_disputes fd
        WHERE fd.restaurant_id = v_rest.id
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

        IF v_open_disputes > 0 THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_NOT_ELIGIBLE', 'customer_blocked', FALSE);
        END IF;

        SELECT COUNT(*)::INTEGER INTO v_completed_online
        FROM public.orders o
        WHERE o.restaurant_id = v_rest.id
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
          AND COALESCE(o.payment_method::TEXT, 'ONLINE') <> 'CASH';

        IF v_completed_online < v_ops.min_orders THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_NOT_ELIGIBLE', 'customer_blocked', FALSE);
        END IF;
    END IF;

    IF p_total_tzs IS NOT NULL AND p_total_tzs > v_ops.max_order_tzs THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'ORDER_EXCEEDS_CASH_LIMIT',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    -- Customer phone verification source of truth (P1-5 trigger-synced from auth.users.phone_confirmed_at)
    SELECT id, COALESCE(is_phone_verified, FALSE) AS is_phone_verified
    INTO v_profile
    FROM public.profiles
    WHERE id = v_uid;

    IF NOT FOUND OR NOT v_profile.is_phone_verified THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'PHONE_NOT_VERIFIED',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    -- Customer refused / no-show block check (2+ non-waived incidents in last 60 days)
    SELECT COUNT(*)::INTEGER INTO v_incidents_count
    FROM public.customer_cash_incidents cci
    WHERE cci.customer_user_id = v_uid
      AND cci.admin_waived = FALSE
      AND cci.reported_at >= clock_timestamp() - make_interval(days => v_ops.block_window_days);

    IF v_incidents_count >= v_ops.block_threshold THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'CUSTOMER_CASH_BLOCKED',
            'customer_blocked', TRUE,
            'incidents_count', v_incidents_count,
            'blocked_reason_en', 'Cash on delivery is temporarily unavailable on your account after missed or refused cash deliveries. You can still pay with mobile money.',
            'blocked_reason_sw', 'Malipo ya taslimu yamezuiwa kwa muda kwenye akaunti yako baada ya oda za taslimu kukataliwa au kutopatikana. Bado unaweza kulipa kwa simu.',
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    -- Max 1 open cash order per customer
    SELECT COUNT(*)::INTEGER INTO v_open_cash_orders
    FROM public.orders o
    WHERE o.user_id = v_uid
      AND o.payment_method = 'CASH'::public.payment_method_enum
      AND o.status NOT IN ('COMPLETED'::public.order_status_enum, 'CANCELLED'::public.order_status_enum);

    IF v_open_cash_orders >= 1 THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'OPEN_CASH_ORDER_EXISTS',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    RETURN jsonb_build_object(
        'eligible', TRUE,
        'reason_code', 'ELIGIBLE',
        'customer_blocked', FALSE,
        'max_order_tzs', v_ops.max_order_tzs,
        'cash_service_fee_enabled', v_ops.cash_service_fee_enabled
    );
END;
$$;

REVOKE ALL ON FUNCTION public.check_cash_eligibility(UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_cash_eligibility(UUID, BIGINT) TO authenticated, service_role;

-- ============================================================================
-- 4. RECREATE create_order_secure (9-ARG WITH p_payment_method DEFAULT NULL)
-- ============================================================================

DROP FUNCTION IF EXISTS public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR
);

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL,
    p_idempotency_key       VARCHAR(120) DEFAULT NULL,
    p_payment_method        public.payment_method_enum DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
    v_existing_order RECORD;
    v_clean_idem_key VARCHAR(120) := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_cash_elig JSONB;
    v_cash_service_fee_enabled BOOLEAN := TRUE;
    v_accept_timeout_minutes INTEGER := 10;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_delivery_fee INTEGER := 0;
    v_total INTEGER := 0;
    v_comm_bps INTEGER := 800;
    v_policy_id UUID := NULL;
    v_comm_reason TEXT := 'DEFAULT';
    v_comm_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_owner_id UUID := NULL;
    v_rest_name TEXT := '';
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
    v_orders_paused BOOLEAN := FALSE;
    v_paused_zones TEXT[] := '{}'::TEXT[];
    v_matched_zone TEXT := NULL;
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
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    -- Idempotency check (atomic per customer + client key)
    IF v_clean_idem_key IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('order_idem:' || v_user_id::text),
            hashtext(v_clean_idem_key)
        );

        SELECT
            id, order_number, subtotal_tzs, service_fee_tzs,
            delivery_fee_tzs, total_tzs, dining_option,
            payment_method, payment_status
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
                'total_tzs', v_existing_order.total_tzs,
                'fulfillment_type', v_existing_order.dining_option,
                'payment_method', v_existing_order.payment_method,
                'payment_status', v_existing_order.payment_status
            );
        END IF;
    END IF;

    -- Race safety for cash orders: lock customer's profile row before open-order & incident checks
    IF v_is_cash THEN
        PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;
    END IF;

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(paused_zones, '{}'::TEXT[]),
        COALESCE(cash_service_fee_enabled, TRUE),
        COALESCE(accept_timeout_minutes, 10)
    INTO
        v_maintenance,
        v_orders_paused,
        v_paused_zones,
        v_cash_service_fee_enabled,
        v_accept_timeout_minutes
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    IF v_orders_paused IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: PLATFORM_ORDERS_PAUSED: New orders are temporarily paused across MloHub.';
    END IF;

    SELECT delivery_min_order_tzs, minimum_order_value_tzs
    INTO v_delivery_min_order_tzs, v_min_order_subtotal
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

    -- Enforce paused neighbourhoods / delivery zones (EXACT match only)
    IF array_length(v_paused_zones, 1) IS NOT NULL THEN
        SELECT pz INTO v_matched_zone
        FROM unnest(v_paused_zones) AS pz
        WHERE length(trim(pz)) > 0
          AND (
              lower(trim(COALESCE(v_branch.ward, ''))) = lower(trim(pz))
              OR lower(trim(COALESCE(v_branch.district, ''))) = lower(trim(pz))
              OR lower(trim(COALESCE(v_branch.region, ''))) = lower(trim(pz))
          )
        LIMIT 1;

        IF v_matched_zone IS NOT NULL THEN
            RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
        END IF;
    END IF;

    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id; END IF;
            IF v_quote.user_id != v_user_id THEN RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.'; END IF;
            IF v_quote.branch_id != p_branch_id THEN RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.'; END IF;
            IF v_quote.consumed_at IS NOT NULL THEN RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id; END IF;
            IF v_quote.expires_at <= v_now THEN RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.'; END IF;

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
            WHERE id = p_delivery_zone_id AND branch_id = p_branch_id AND is_active = TRUE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.', p_delivery_zone_id, p_branch_id;
            END IF;

            IF array_length(v_paused_zones, 1) IS NOT NULL THEN
                SELECT pz INTO v_matched_zone
                FROM unnest(v_paused_zones) AS pz
                WHERE length(trim(pz)) > 0
                  AND (
                      lower(trim(COALESCE(v_zone.zone_name, ''))) = lower(trim(pz))
                      OR EXISTS (
                          SELECT 1 FROM unnest(COALESCE(v_zone.supported_wards, '{}'::TEXT[])) AS w
                          WHERE lower(trim(w)) = lower(trim(pz))
                      )
                  )
                LIMIT 1;

                IF v_matched_zone IS NOT NULL THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
                END IF;
            END IF;

            v_delivery_fee := v_zone.fee_tzs;
            v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    -- Daily portion limits (now includes PENDING_CASH as real orders)
    FOR v_limit_item IN
        SELECT req.menu_item_id, SUM(req.quantity)::INTEGER AS requested_qty
        FROM jsonb_to_recordset(p_items) AS req(menu_item_id VARCHAR(80), quantity INTEGER)
        GROUP BY req.menu_item_id
        ORDER BY req.menu_item_id ASC
    LOOP
        IF v_limit_item.requested_qty IS NULL OR v_limit_item.requested_qty <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT mi.item_name, bmi.daily_limit
        INTO v_item_name, v_item_daily_limit
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_items bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_limit_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

        IF FOUND AND v_item_daily_limit IS NOT NULL THEN
            PERFORM pg_advisory_xact_lock(hashtext(p_branch_id::text), hashtext(v_limit_item.menu_item_id::text));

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
                  o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
                  OR o.created_at > (v_now - INTERVAL '15 minutes')
              );

            IF (v_sold_today + v_limit_item.requested_qty) > v_item_daily_limit THEN
                RAISE EXCEPTION '409 Conflict: DAILY_LIMIT_REACHED: Menu item "%" has only % portion(s) remaining today.',
                    v_item_name, GREATEST(v_item_daily_limit - v_sold_today, 0);
            END IF;
        END IF;
    END LOOP;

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
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id; END IF;
        IF v_is_archived = TRUE THEN RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name; END IF;

        IF v_is_expired_temp THEN
            SELECT COALESCE(mi.is_available, TRUE), COALESCE(mi.stock_status, 'IN_STOCK'::item_stock_status_enum)
            INTO v_is_available, v_item_stock_status
            FROM public.menu_items mi WHERE mi.id = v_item.menu_item_id;
        END IF;

        IF v_item_unavail_until IS NOT NULL AND v_item_unavail_until > v_now
           AND (v_item_op_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
                OR v_item_stock_status = 'TEMPORARILY_UNAVAILABLE') THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_is_available = FALSE THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name; END IF;
        IF v_item_stock_status = 'OUT_OF_STOCK' THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name; END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.', v_item_name, v_item_daypart_start, v_item_daypart_end;
            END IF;
        END IF;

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

    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    IF v_is_cash AND NOT v_cash_service_fee_enabled THEN
        v_service_fee := 0;
    ELSE
        v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);
    END IF;

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    -- Enforce server-side cash eligibility under customer profile FOR UPDATE lock
    IF v_is_cash THEN
        v_cash_elig := public.check_cash_eligibility(p_branch_id, v_total);
        IF COALESCE((v_cash_elig->>'eligible')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION '403 Forbidden: CASH_NOT_ELIGIBLE:%', COALESCE(v_cash_elig->>'reason_code', 'NOT_ELIGIBLE');
        END IF;
    END IF;

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_status, payment_method, accept_by_at,
        subtotal_tzs, service_fee_tzs, total_tzs, delivery_fee_tzs,
        dining_option, delivery_address, special_instructions,
        delivery_quote_id, delivery_distance_meters, delivery_duration_seconds,
        delivery_destination_latitude, delivery_destination_longitude,
        estimated_prep_minutes, idempotency_key, created_at, updated_at
    ) VALUES (
        v_order_id, v_order_number, v_user_id, v_restaurant_id, p_branch_id,
        'PENDING',
        CASE WHEN v_is_cash THEN 'PENDING_CASH'::public.payment_status_enum ELSE 'PENDING'::public.payment_status_enum END,
        p_payment_method,
        CASE WHEN v_is_cash THEN v_now + make_interval(mins => v_accept_timeout_minutes) ELSE NULL END,
        v_subtotal, v_service_fee, v_total, v_delivery_fee,
        p_fulfillment_type, p_delivery_address, p_special_instructions,
        p_delivery_quote_id, v_quote_distance, v_quote_duration,
        v_quote_dest_lat, v_quote_dest_lng,
        v_prep_quote, v_clean_idem_key, v_now, v_now
    );

    IF p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now, consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT COALESCE(bmi.price_tzs, mi.price_tzs), COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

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

    -- For CASH orders: freeze commission & service fee snapshot at creation time + emit ORDER_CREATED outbox event
    IF v_is_cash THEN
        SELECT bps, policy_id, reason
        INTO v_comm_bps, v_policy_id, v_comm_reason
        FROM public.resolve_commission_bps(v_restaurant_id, p_fulfillment_type, v_now);

        v_comm_bps := COALESCE(v_comm_bps, 800);
        v_comm_reason := COALESCE(v_comm_reason, 'DEFAULT');
        v_comm_tzs := (v_subtotal * v_comm_bps + 5000) / 10000;
        v_net_payable_tzs := v_subtotal - v_comm_tzs + v_delivery_fee;

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order_id, v_restaurant_id, NULL, v_subtotal,
            v_service_fee, v_delivery_fee, 0,
            v_comm_tzs, v_net_payable_tzs, v_policy_id,
            v_comm_bps, 'TZS', v_comm_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        SELECT owner_id, name INTO v_owner_id, v_rest_name
        FROM public.restaurants WHERE id = v_restaurant_id;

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
                'payment_method', 'CASH',
                'total_tzs', v_total,
                'recipient_user_id', v_owner_id
            ),
            'cash_order_created:' || v_order_id,
            'HIGH'::public.notification_priority_enum,
            'TRANSACTIONAL'::public.communication_class_enum
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                order_id, restaurant_id, action_type, data
            ) VALUES (
                v_owner_id, 'NEW_CASH_ORDER', 'ORDER',
                'New cash order ' || v_order_number,
                'Oda mpya ya taslimu ' || v_order_number,
                'Cash on delivery order for TZS ' || v_total::TEXT || '. Manual acceptance required.',
                'Oda ya malipo ya taslimu ya TZS ' || v_total::TEXT || '. Inahitaji kukubaliwa.',
                v_order_id, v_restaurant_id, 'OPEN_ORDER',
                jsonb_build_object('order_id', v_order_id, 'payment_method', 'CASH', 'total_tzs', v_total)
            );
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
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type,
        'payment_method', p_payment_method,
        'payment_status', CASE WHEN v_is_cash THEN 'PENDING_CASH' ELSE 'PENDING' END
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum
) TO authenticated, service_role;

-- ============================================================================
-- 5. CONFIRM CASH RECEIVED & ADMIN MISMATCH RESOLUTION & CUSTOMER CANCEL
-- ============================================================================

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
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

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
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'order_id', v_order.id,
            'cash_collected_tzs', v_order.cash_collected_tzs
        );
    END IF;

    IF v_order.status NOT IN ('READY'::public.order_status_enum, 'OUT_FOR_DELIVERY'::public.order_status_enum) THEN
        RAISE EXCEPTION '409 Conflict: Order must be READY or OUT_FOR_DELIVERY before confirming cash (current: %).', v_order.status;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.financial_disputes fd
        WHERE fd.entity_type = 'ORDER'
          AND fd.entity_id = p_order_id
          AND fd.reason_code = 'CASH_AMOUNT_MISMATCH'
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
    ) THEN
        RAISE EXCEPTION '409 Conflict: Cash confirmation for order % is already under admin review.', p_order_id;
    END IF;

    IF p_amount_tzs IS NULL OR p_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Cash amount must be non-negative.';
    END IF;

    -- Mismatch opens a dispute and blocks completion until admin resolves
    IF p_amount_tzs <> v_order.total_tzs THEN
        INSERT INTO public.financial_disputes (
            dispute_type, entity_type, entity_id,
            customer_user_id, restaurant_id,
            disputed_amount_tzs, opened_by, reason_code, description, status
        ) VALUES (
            'PAYMENT_MISMATCH'::public.financial_dispute_type_enum,
            'ORDER',
            v_order.id,
            v_order.user_id,
            v_order.restaurant_id,
            ABS(v_order.total_tzs - p_amount_tzs),
            COALESCE(v_uid, v_order.user_id),
            'CASH_AMOUNT_MISMATCH',
            'Restaurant reported cash received TZS ' || p_amount_tzs::TEXT || ' vs order total TZS ' || v_order.total_tzs::TEXT,
            'UNDER_REVIEW'::public.financial_dispute_status_enum
        )
        RETURNING id INTO v_dispute_id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'disputed', TRUE,
            'dispute_id', v_dispute_id,
            'expected_total_tzs', v_order.total_tzs,
            'reported_amount_tzs', p_amount_tzs
        );
    END IF;

    SELECT * INTO v_snap
    FROM public.order_financial_snapshots
    WHERE order_id = v_order.id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Missing order_financial_snapshots for cash order %.', v_order.id;
    END IF;

    -- Post ONLY commission + service fee as CASH_COMMISSION_DUE on RESTAURANT_RECEIVABLE (never RESTAURANT_PAYABLE)
    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);

    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id,
            'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum,
            v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee for ' || v_order.order_number,
            'ORDER',
            v_order.id,
            jsonb_build_object(
                'order_number', v_order.order_number,
                'platform_commission_tzs', v_snap.platform_commission_tzs,
                'customer_service_fee_tzs', v_snap.customer_service_fee_tzs,
                'cash_collected_tzs', p_amount_tzs
            )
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

    RETURN jsonb_build_object(
        'success', TRUE,
        'disputed', FALSE,
        'order_id', v_order.id,
        'cash_collected_tzs', p_amount_tzs,
        'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id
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
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_collected_amount_tzs IS NULL OR p_collected_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Collected amount must be non-negative.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Resolution note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Missing snapshot for cash order %.', v_order.id;
    END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id,
            'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum,
            v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee (admin resolved) for ' || v_order.order_number,
            'ORDER',
            v_order.id,
            jsonb_build_object(
                'order_number', v_order.order_number,
                'admin_resolved_by', v_uid,
                'cash_collected_tzs', p_collected_amount_tzs
            )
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

    UPDATE public.financial_disputes
    SET status = 'RESOLVED_RESTAURANT_FAVOR'::public.financial_dispute_status_enum,
        resolution = trim(p_note),
        assigned_admin = COALESCE(assigned_admin, v_uid),
        resolved_at = clock_timestamp()
    WHERE entity_type = 'ORDER'
      AND entity_id = v_order.id
      AND reason_code = 'CASH_AMOUNT_MISMATCH'
      AND status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'RESOLVE_CASH_MISMATCH',
        'ORDER',
        v_order.id,
        jsonb_build_object(
            'collected_amount_tzs', p_collected_amount_tzs,
            'receivable_posted_tzs', v_receivable_due,
            'note', trim(p_note)
        )
    );

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', v_order.id,
        'cash_collected_tzs', p_collected_amount_tzs,
        'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_cash_order_by_customer_secure(
    p_order_id VARCHAR(80),
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_order RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.user_id <> v_uid THEN
        RAISE EXCEPTION '403 Forbidden: You can only cancel your own order.';
    END IF;

    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Only cash orders can be cancelled via this path.';
    END IF;

    IF v_order.status = 'CANCELLED' THEN
        RETURN jsonb_build_object('success', TRUE, 'idempotent', TRUE, 'order_id', v_order.id);
    END IF;

    IF v_order.status <> 'PENDING'::public.order_status_enum THEN
        RAISE EXCEPTION '409 Conflict: Cash orders can only be cancelled free of charge before the restaurant accepts.';
    END IF;

    UPDATE public.orders
    SET status = 'CANCELLED'::public.order_status_enum,
        payment_status = 'CANCELLED'::public.payment_status_enum,
        cancellation_source = 'CUSTOMER',
        cancellation_reason_code = 'CUSTOMER_REQUEST',
        cancellation_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Cancelled by customer before acceptance'),
        cancelled_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    RETURN jsonb_build_object('success', TRUE, 'order_id', v_order.id, 'status', 'CANCELLED');
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_cash_order_by_customer_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_cash_order_by_customer_secure(VARCHAR, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_waive_cash_incident_secure(
    p_incident_id UUID,
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_inc RECORD;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Waiver note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_inc FROM public.customer_cash_incidents WHERE id = p_incident_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Cash incident % does not exist.', p_incident_id;
    END IF;

    UPDATE public.customer_cash_incidents
    SET admin_waived = TRUE,
        admin_reviewed_at = clock_timestamp(),
        admin_reviewed_by = v_uid,
        admin_note = trim(p_note)
    WHERE id = p_incident_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'WAIVE_CASH_INCIDENT',
        'CUSTOMER_CASH_INCIDENT',
        p_incident_id::TEXT,
        jsonb_build_object('customer_user_id', v_inc.customer_user_id, 'order_id', v_inc.order_id, 'note', trim(p_note))
    );

    RETURN jsonb_build_object('success', TRUE, 'incident_id', p_incident_id, 'admin_waived', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_waive_cash_incident_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_waive_cash_incident_secure(UUID, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 6. RECREATE finalize_payment_capture_rpc (+ Case 0 COMMISSION_SETTLEMENT)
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
BEGIN
    -- 1. Locate payment
    SELECT * INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record % not found', p_payment_id;
    END IF;

    -- 2. Idempotency check
    IF EXISTS (
        SELECT 1 FROM public.financial_posting_batches
        WHERE idempotency_key = p_idempotency_key
    ) THEN
        RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Payment capture already processed (idempotent)');
    END IF;

    -- 3. Verify payment amount
    IF v_payment.amount_tzs <> p_captured_amount_tzs THEN
        RAISE EXCEPTION 'Captured amount % does not match recorded payment amount %',
            p_captured_amount_tzs, v_payment.amount_tzs;
    END IF;

    -- 4. Case 0: COMMISSION_SETTLEMENT (restaurant paying MloHub what it owes)
    --    Skips all order/reservation logic; credits RESTAURANT_RECEIVABLE up to owed,
    --    and posts any excess as RESTAURANT_PAYABLE credit so overpayment is never lost.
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
        ) VALUES (
            'COMMISSION_SETTLEMENT', p_captured_amount_tzs, FALSE, p_idempotency_key
        ) RETURNING id INTO v_batch_id;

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
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Linked order % not found', v_payment.order_id;
        END IF;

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
        ) VALUES (
            'PAYMENT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key
        ) RETURNING id INTO v_batch_id;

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
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Linked reservation % not found', v_payment.reservation_id;
        END IF;

        INSERT INTO public.financial_posting_batches (
            batch_type, total_amount_tzs, is_balanced, idempotency_key
        ) VALUES (
            'RESERVATION_DEPOSIT_CAPTURE', p_captured_amount_tzs, FALSE, p_idempotency_key
        ) RETURNING id INTO v_batch_id;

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

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment.id,
        'batch_id', v_batch_id,
        'amount_tzs', p_captured_amount_tzs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_payment_capture_rpc(VARCHAR, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payment_capture_rpc(VARCHAR, TEXT, TEXT, BIGINT, TEXT) TO service_role;

-- ============================================================================
-- 7. ADMIN & OWNER CASH SETTINGS + ADMIN CASH REPORT & AGEING
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_platform_cash_settings_secure(
    p_cash_enabled BOOLEAN DEFAULT NULL,
    p_cash_service_fee_enabled BOOLEAN DEFAULT NULL,
    p_auto_eligible_min_orders INTEGER DEFAULT NULL,
    p_max_order_tzs BIGINT DEFAULT NULL,
    p_max_owed_tzs BIGINT DEFAULT NULL,
    p_max_owed_days INTEGER DEFAULT NULL,
    p_reason TEXT DEFAULT 'Admin cash settings update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_engine TEXT := 'V1';
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_cash_enabled IS TRUE THEN
        SELECT COALESCE(settlement_engine, 'V1') INTO v_engine
        FROM public.platform_financial_settings LIMIT 1;

        IF COALESCE(v_engine, 'V1') <> 'V2' THEN
            RAISE EXCEPTION '400 Bad Request: Cash on delivery requires Settlement v2 so owed commissions can be netted automatically. Switch settlement_engine to V2 first.';
        END IF;
    END IF;

    UPDATE public.platform_operational_settings
    SET cash_enabled = COALESCE(p_cash_enabled, cash_enabled),
        cash_service_fee_enabled = COALESCE(p_cash_service_fee_enabled, cash_service_fee_enabled),
        cash_auto_eligible_min_orders = COALESCE(p_auto_eligible_min_orders, cash_auto_eligible_min_orders),
        cash_max_order_tzs = COALESCE(p_max_order_tzs, cash_max_order_tzs),
        cash_max_owed_tzs = COALESCE(p_max_owed_tzs, cash_max_owed_tzs),
        cash_max_owed_days = COALESCE(p_max_owed_days, cash_max_owed_days),
        updated_by = v_uid,
        updated_at = clock_timestamp(),
        change_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Admin cash settings update')
    WHERE id = TRUE;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'UPDATE_PLATFORM_CASH_SETTINGS',
        'PLATFORM_OPERATIONAL_SETTINGS',
        'cash_settings',
        jsonb_build_object(
            'cash_enabled', p_cash_enabled,
            'cash_service_fee_enabled', p_cash_service_fee_enabled,
            'auto_eligible_min_orders', p_auto_eligible_min_orders,
            'max_order_tzs', p_max_order_tzs,
            'max_owed_tzs', p_max_owed_tzs,
            'max_owed_days', p_max_owed_days,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_restaurant_cash_approval_secure(
    p_restaurant_id VARCHAR(80),
    p_approved BOOLEAN,
    p_reason TEXT DEFAULT 'Admin cash approval update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    PERFORM public.require_admin_aal2();

    UPDATE public.restaurants
    SET cash_approved_by_admin = COALESCE(p_approved, FALSE),
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'SET_RESTAURANT_CASH_APPROVAL',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object('approved', COALESCE(p_approved, FALSE), 'reason', p_reason)
    );

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'cash_approved_by_admin', COALESCE(p_approved, FALSE));
END;
$$;

CREATE OR REPLACE FUNCTION public.set_branch_cash_opt_in_secure(
    p_branch_id UUID,
    p_enabled BOOLEAN,
    p_accept_agreement BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_branch RECORD;
    v_is_owner BOOLEAN := FALSE;
    v_has_agreement BOOLEAN := FALSE;
BEGIN
    SELECT rb.id, rb.restaurant_id, r.owner_id, r.cash_agreement_accepted_at
    INTO v_branch
    FROM public.restaurant_branches rb
    JOIN public.restaurants r ON r.id = rb.restaurant_id
    WHERE rb.id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
        v_is_owner := (v_branch.owner_id = v_uid) OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = v_branch.restaurant_id
              AND rm.user_id = v_uid
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
        );
        IF NOT v_is_owner AND NOT public.is_admin(v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Only the restaurant owner or admin can toggle branch cash opt-in.';
        END IF;
    END IF;

    v_has_agreement := (v_branch.cash_agreement_accepted_at IS NOT NULL) OR COALESCE(p_accept_agreement, FALSE);
    IF COALESCE(p_enabled, FALSE) AND NOT v_has_agreement THEN
        RAISE EXCEPTION '400 Bad Request: You must accept the cash-on-delivery agreement before enabling cash orders.';
    END IF;

    IF COALESCE(p_accept_agreement, FALSE) AND v_branch.cash_agreement_accepted_at IS NULL THEN
        UPDATE public.restaurants
        SET cash_agreement_accepted_at = clock_timestamp(),
            cash_agreement_accepted_by = v_uid
        WHERE id = v_branch.restaurant_id;
    END IF;

    UPDATE public.restaurant_branches
    SET cash_enabled = COALESCE(p_enabled, FALSE),
        updated_at = clock_timestamp()
    WHERE id = p_branch_id;

    RETURN jsonb_build_object('success', TRUE, 'branch_id', p_branch_id, 'cash_enabled', COALESCE(p_enabled, FALSE));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_cash_report(
    p_days INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_days INTEGER := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
    v_settings JSONB;
    v_daily JSONB;
    v_by_restaurant JSONB;
    v_ageing JSONB;
    v_incidents JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
       AND NOT public.is_admin(v_uid) THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT jsonb_build_object(
        'cash_enabled', COALESCE(pos.cash_enabled, FALSE),
        'cash_service_fee_enabled', COALESCE(pos.cash_service_fee_enabled, TRUE),
        'cash_auto_eligible_min_orders', COALESCE(pos.cash_auto_eligible_min_orders, 20),
        'cash_max_order_tzs', COALESCE(pos.cash_max_order_tzs, 50000),
        'cash_max_owed_tzs', COALESCE(pos.cash_max_owed_tzs, 100000),
        'cash_max_owed_days', COALESCE(pos.cash_max_owed_days, 14),
        'settlement_engine', COALESCE((SELECT settlement_engine FROM public.platform_financial_settings LIMIT 1), 'V1')
    )
    INTO v_settings
    FROM public.platform_operational_settings pos
    WHERE pos.id = TRUE;

    SELECT COALESCE(jsonb_agg(row_to_json(d) ORDER BY d.day DESC), '[]'::jsonb)
    INTO v_daily
    FROM (
        SELECT
            (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day,
            COUNT(*)::INTEGER AS total_orders,
            COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER AS completed_orders,
            COUNT(*) FILTER (WHERE o.cancellation_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE'))::INTEGER AS refused_or_noshow,
            COALESCE(SUM(o.total_tzs) FILTER (WHERE o.status = 'COMPLETED'), 0)::BIGINT AS completed_cash_tzs
        FROM public.orders o
        WHERE o.payment_method = 'CASH'::public.payment_method_enum
          AND o.created_at >= clock_timestamp() - make_interval(days => v_days)
        GROUP BY 1
    ) d;

    SELECT COALESCE(jsonb_agg(row_to_json(rr) ORDER BY rr.completed_cash_tzs DESC), '[]'::jsonb)
    INTO v_by_restaurant
    FROM (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            COALESCE(r.cash_approved_by_admin, FALSE) AS cash_approved_by_admin,
            COALESCE(r.cash_suspended_for_debt, FALSE) AS cash_suspended_for_debt,
            COUNT(o.id)::INTEGER AS total_orders,
            COUNT(o.id) FILTER (WHERE o.status = 'COMPLETED')::INTEGER AS completed_orders,
            COALESCE(SUM(o.total_tzs) FILTER (WHERE o.status = 'COMPLETED'), 0)::BIGINT AS completed_cash_tzs
        FROM public.restaurants r
        LEFT JOIN public.orders o
            ON o.restaurant_id = r.id
           AND o.payment_method = 'CASH'::public.payment_method_enum
           AND o.created_at >= clock_timestamp() - make_interval(days => v_days)
        GROUP BY r.id, r.name, r.cash_approved_by_admin, r.cash_suspended_for_debt
    ) rr;

    -- Receivables ageing buckets: 0-7, 8-14, 15-30, 30+ days
    SELECT jsonb_build_object(
        'bucket_0_7_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days <= 7), 0)::BIGINT,
        'bucket_8_14_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days BETWEEN 8 AND 14), 0)::BIGINT,
        'bucket_15_30_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days BETWEEN 15 AND 30), 0)::BIGINT,
        'bucket_30_plus_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days > 30), 0)::BIGINT
    )
    INTO v_ageing
    FROM (
        SELECT
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END AS net_amt,
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - fle.occurred_at)) / 86400.0)::INTEGER) AS age_days
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi
              JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
              WHERE msi.ledger_entry_id = fle.id AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
          )
    ) aged;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', cci.id,
            'order_id', cci.order_id,
            'customer_user_id', cci.customer_user_id,
            'restaurant_id', cci.restaurant_id,
            'restaurant_name', r.name,
            'reason_code', cci.reason_code,
            'note', cci.note,
            'reported_at', cci.reported_at,
            'admin_waived', cci.admin_waived,
            'admin_note', cci.admin_note
        ) ORDER BY cci.reported_at DESC
    ), '[]'::jsonb)
    INTO v_incidents
    FROM public.customer_cash_incidents cci
    JOIN public.restaurants r ON r.id = cci.restaurant_id
    WHERE cci.reported_at >= clock_timestamp() - make_interval(days => v_days);

    RETURN jsonb_build_object(
        'settings', v_settings,
        'daily', v_daily,
        'by_restaurant', v_by_restaurant,
        'receivables_ageing', v_ageing,
        'incidents', v_incidents
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_platform_cash_settings_secure(BOOLEAN, BOOLEAN, INTEGER, BIGINT, BIGINT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_platform_cash_settings_secure(BOOLEAN, BOOLEAN, INTEGER, BIGINT, BIGINT, INTEGER, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_restaurant_cash_approval_secure(VARCHAR, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_restaurant_cash_approval_secure(VARCHAR, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_branch_cash_opt_in_secure(UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_branch_cash_opt_in_secure(UUID, BOOLEAN, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_admin_cash_report(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_cash_report(INTEGER) TO authenticated, service_role;
