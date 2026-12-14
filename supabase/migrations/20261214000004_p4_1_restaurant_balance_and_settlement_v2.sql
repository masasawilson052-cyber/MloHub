-- Migration: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql
-- Purpose: Prompt P4-1 — Restaurant running ledger balance, statement,
--   Settlement v2 engine (with single-active-engine two-admin switch),
--   two-admin manual adjustments, opening-balance dry-run/apply RPC,
--   payout schedule management, and admin balances overview.
--
-- Balance definitions (derived directly from financial_ledger_entries — no double posting):
--   pending_tzs        : Net unsettled RESTAURANT_PAYABLE entries not on hold (captured orders
--                        not yet COMPLETED or inside the current unsettled period).
--   available_tzs      : Sum of positive net_payable_tzs on non-PAID, non-ON_HOLD, non-CANCELLED
--                        merchant_settlements (settled, not on hold, not yet paid).
--   on_hold_tzs        : Sum of ON_HOLD settlements + unsettled RESTAURANT_PAYABLE entries
--                        linked to open financial_disputes.
--   owed_to_mlohub_tzs : Net RESTAURANT_RECEIVABLE balance (cash commissions, negative carry)
--                        plus any negative unsettled RESTAURANT_PAYABLE balance.
--   next_payout_date   : Computed in Africa/Dar_es_Salaam from restaurants.payout_schedule
--                        ('DAILY' => tomorrow; 'WEEKLY' => next matching payout_weekday).

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS payout_schedule TEXT NOT NULL DEFAULT 'DAILY'
        CHECK (payout_schedule IN ('DAILY', 'WEEKLY')),
    ADD COLUMN IF NOT EXISTS payout_weekday SMALLINT NOT NULL DEFAULT 2
        CHECK (payout_weekday BETWEEN 0 AND 6);

ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS min_payout_amount_tzs BIGINT NOT NULL DEFAULT 5000
        CHECK (min_payout_amount_tzs >= 0),
    ADD COLUMN IF NOT EXISTS settlement_engine TEXT NOT NULL DEFAULT 'V1'
        CHECK (settlement_engine IN ('V1', 'V2'));

ALTER TABLE public.merchant_settlements
    ADD COLUMN IF NOT EXISTS carried_in_balance_tzs BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS carried_out_balance_tzs BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cash_commission_tzs BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS carry_reason TEXT,
    ADD COLUMN IF NOT EXISTS settlement_engine TEXT NOT NULL DEFAULT 'V1'
        CHECK (settlement_engine IN ('V1', 'V2'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_merchant_settlements_period_unique
    ON public.merchant_settlements (restaurant_id, period_start, period_end)
    WHERE status <> 'CANCELLED'::public.merchant_settlement_status_enum;

CREATE INDEX IF NOT EXISTS idx_fin_ledger_rest_occurred_id
    ON public.financial_ledger_entries (restaurant_id, occurred_at ASC, id ASC)
    WHERE restaurant_id IS NOT NULL;

-- Two-admin manual ledger adjustment requests
CREATE TABLE IF NOT EXISTS public.restaurant_ledger_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id),
    direction TEXT NOT NULL CHECK (direction IN ('CREDIT_RESTAURANT', 'DEBIT_RESTAURANT')),
    amount_tzs BIGINT NOT NULL CHECK (amount_tzs > 0),
    reason TEXT NOT NULL CHECK (length(trim(reason)) >= 5),
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    requested_by UUID NOT NULL REFERENCES auth.users(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    approved_by UUID NULL REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ NULL,
    rejection_reason TEXT NULL,
    batch_id UUID NULL REFERENCES public.financial_posting_batches(id)
);

CREATE INDEX IF NOT EXISTS idx_rest_ledger_adj_rest ON public.restaurant_ledger_adjustments (restaurant_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_rest_ledger_adj_status ON public.restaurant_ledger_adjustments (status);

ALTER TABLE public.restaurant_ledger_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read restaurant_ledger_adjustments" ON public.restaurant_ledger_adjustments;
CREATE POLICY "Admins read restaurant_ledger_adjustments"
    ON public.restaurant_ledger_adjustments
    FOR SELECT
    TO authenticated
    USING (public.is_admin(auth.uid()));

-- Two-admin settlement engine switch requests (V1 <-> V2)
CREATE TABLE IF NOT EXISTS public.settlement_engine_switch_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_engine TEXT NOT NULL CHECK (from_engine IN ('V1', 'V2')),
    to_engine TEXT NOT NULL CHECK (to_engine IN ('V1', 'V2')),
    reason TEXT NOT NULL CHECK (length(trim(reason)) >= 5),
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    requested_by UUID NOT NULL REFERENCES auth.users(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    approved_by UUID NULL REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ NULL,
    CHECK (from_engine <> to_engine)
);

CREATE INDEX IF NOT EXISTS idx_settlement_engine_switch_status
    ON public.settlement_engine_switch_requests (status, requested_at DESC);

ALTER TABLE public.settlement_engine_switch_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read settlement_engine_switch_requests" ON public.settlement_engine_switch_requests;
CREATE POLICY "Admins read settlement_engine_switch_requests"
    ON public.settlement_engine_switch_requests
    FOR SELECT
    TO authenticated
    USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 2. INTERNAL HELPER: NEXT PAYOUT DATE (Africa/Dar_es_Salaam)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._compute_next_payout_date(
    p_from_date DATE,
    p_schedule TEXT,
    p_weekday SMALLINT
)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_dow INT;
    v_delta INT;
BEGIN
    IF COALESCE(p_schedule, 'DAILY') = 'WEEKLY' THEN
        v_dow := EXTRACT(DOW FROM p_from_date)::INT;
        v_delta := ((COALESCE(p_weekday, 2)::INT - v_dow + 7) % 7);
        IF v_delta = 0 THEN
            v_delta := 7;
        END IF;
        RETURN p_from_date + v_delta;
    END IF;
    RETURN p_from_date + 1;
END;
$$;

-- ============================================================================
-- 3. INTERNAL DOUBLE-ENTRY POSTER FOR NEW LEDGER KINDS ONLY (NO DOUBLE POSTING)
-- ============================================================================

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
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Internal ledger movement requires service_role.';
    END IF;

    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Ledger movement amount must be positive.';
    END IF;

    -- Strictly forbid re-posting canonical online sale or payout entry types
    IF p_entry_type NOT IN (
        'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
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
        WHEN p_entry_type = 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum
            THEN 'PLATFORM_REVENUE'::public.financial_account_type_enum
        ELSE 'ADJUSTMENT_ACCOUNT'::public.financial_account_type_enum
    END;

    v_entity_id := COALESCE(p_entity_id, p_restaurant_id);

    INSERT INTO public.financial_posting_batches (
        batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
        p_entry_type::TEXT, p_amount_tzs, TRUE, p_idempotency_key
    )
    RETURNING id INTO v_batch_id;

    -- Leg 1: Restaurant payable or receivable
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

    -- Leg 2: Balancing platform counterparty leg (restaurant_id NULL so restaurant views stay clean)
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

REVOKE ALL ON FUNCTION public.post_restaurant_ledger_movement_internal(
    VARCHAR, public.financial_entry_type_enum, public.financial_account_type_enum,
    public.financial_direction_enum, BIGINT, VARCHAR, TEXT, VARCHAR, VARCHAR, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_restaurant_ledger_movement_internal(
    VARCHAR, public.financial_entry_type_enum, public.financial_account_type_enum,
    public.financial_direction_enum, BIGINT, VARCHAR, TEXT, VARCHAR, VARCHAR, JSONB
) TO service_role;

-- ============================================================================
-- 4. RECREATE run_daily_merchant_settlements_job FROM 20261211000008 (+ V1 GUARD)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.run_daily_merchant_settlements_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_period_start TIMESTAMPTZ := (v_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end TIMESTAMPTZ := ((v_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_active_engine TEXT := 'V1';
    v_rest RECORD;
    v_entry RECORD;
    v_settlement_id UUID;
    v_ref VARCHAR(100);
    v_gross BIGINT;
    v_refunds BIGINT;
    v_net BIGINT;
    v_item_count INTEGER;
    v_created INTEGER := 0;
    v_skipped INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for daily settlement cron.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') INTO v_active_engine
    FROM public.platform_financial_settings
    LIMIT 1;

    IF COALESCE(v_active_engine, 'V1') <> 'V1' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'skipped_engine', TRUE,
            'active_engine', v_active_engine,
            'settlement_date', v_date,
            'created_count', 0,
            'skipped_count', 0
        );
    END IF;

    FOR v_rest IN
        SELECT DISTINCT fle.restaurant_id
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id IS NOT NULL
          AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.occurred_at >= v_period_start
          AND fle.occurred_at < v_period_end
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi
              WHERE msi.ledger_entry_id = fle.id
          )
    LOOP
        PERFORM pg_advisory_xact_lock(hashtext('daily_settlement:' || v_rest.restaurant_id || ':' || v_date::TEXT));

        -- Strict idempotency: at most 1 daily settlement per restaurant per day
        IF EXISTS (
            SELECT 1 FROM public.merchant_settlements
            WHERE restaurant_id = v_rest.restaurant_id
              AND settlement_date = v_date
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_gross := 0;
        v_refunds := 0;
        v_net := 0;
        v_item_count := 0;

        -- Compute net payable from unsettled ledger rows for v_date (excluding open disputes & uncompleted ORDER rows)
        SELECT
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'), 0)::BIGINT,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'), 0)::BIGINT,
            COUNT(*)::INTEGER
        INTO v_gross, v_refunds, v_item_count
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_rest.restaurant_id
          AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
          AND fle.occurred_at >= v_period_start
          AND fle.occurred_at < v_period_end
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi WHERE msi.ledger_entry_id = fle.id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.financial_disputes fd
              WHERE fd.restaurant_id = v_rest.restaurant_id
                AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
                AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
          )
          AND (
              fle.entity_type <> 'ORDER' OR EXISTS (
                  SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
              )
          );

        v_net := v_gross - v_refunds;
        IF v_item_count = 0 OR v_net <= 0 THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_ref := 'DAILY-' || TO_CHAR(v_date, 'YYYYMMDD') || '-' || UPPER(SUBSTRING(v_rest.restaurant_id FROM 1 FOR 12)) || '-' || SUBSTRING(gen_random_uuid()::text FROM 1 FOR 4);

        INSERT INTO public.merchant_settlements (
            restaurant_id, period_start, period_end, settlement_date, expected_payout_date,
            currency, gross_sales_tzs, platform_fees_tzs, refund_adjustments_tzs,
            dispute_adjustments_tzs, other_adjustments_tzs, net_payable_tzs,
            status, reference, settlement_engine
        ) VALUES (
            v_rest.restaurant_id, v_period_start, v_period_end, v_date, (v_date + 1),
            'TZS', v_gross, 0, v_refunds,
            0, 0, v_net,
            'PENDING_APPROVAL'::public.merchant_settlement_status_enum, v_ref, 'V1'
        )
        RETURNING id INTO v_settlement_id;

        FOR v_entry IN
            SELECT fle.*
            FROM public.financial_ledger_entries fle
            WHERE fle.restaurant_id = v_rest.restaurant_id
              AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
              AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
              AND fle.occurred_at >= v_period_start
              AND fle.occurred_at < v_period_end
              AND NOT EXISTS (
                  SELECT 1 FROM public.merchant_settlement_items msi WHERE msi.ledger_entry_id = fle.id
              )
              AND NOT EXISTS (
                  SELECT 1 FROM public.financial_disputes fd
                  WHERE fd.restaurant_id = v_rest.restaurant_id
                    AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
                    AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
              )
              AND (
                  fle.entity_type <> 'ORDER' OR EXISTS (
                      SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
                  )
              )
            ORDER BY fle.occurred_at ASC
        LOOP
            INSERT INTO public.merchant_settlement_items (
                settlement_id, ledger_entry_id, order_id, payment_id,
                entry_type, gross_tzs, fee_tzs, adjustment_tzs, net_tzs
            ) VALUES (
                v_settlement_id, v_entry.id,
                CASE WHEN v_entry.entity_type = 'ORDER' THEN v_entry.entity_id ELSE NULL END,
                v_entry.payment_id,
                v_entry.entry_type,
                CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE 0 END,
                0,
                CASE WHEN v_entry.direction = 'DEBIT' THEN -v_entry.amount_tzs ELSE 0 END,
                CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE -v_entry.amount_tzs END
            );
        END LOOP;

        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'settlement_date', v_date,
        'created_count', v_created,
        'skipped_count', v_skipped
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_daily_merchant_settlements_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_merchant_settlements_job(DATE) TO service_role;

-- ============================================================================
-- 5. RESTAURANT BALANCE RPC (DERIVED FROM EXISTING LEDGER ENTRIES)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_restaurant_balance(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_today_eat DATE := (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_schedule TEXT := 'DAILY';
    v_weekday SMALLINT := 2;
    v_min_payout BIGINT := 5000;
    v_available BIGINT := 0;
    v_on_hold_settlements BIGINT := 0;
    v_on_hold_disputes BIGINT := 0;
    v_unsettled_payable BIGINT := 0;
    v_receivable_net BIGINT := 0;
    v_carried_out_latest BIGINT := 0;
    v_pending BIGINT := 0;
    v_owed_to_mlohub BIGINT := 0;
    v_on_hold BIGINT := 0;
    v_next_payout_date DATE;
    v_active_engine TEXT := 'V1';
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR NOT public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Finance access required for restaurant balance.';
        END IF;
    END IF;

    SELECT COALESCE(r.payout_schedule, 'DAILY'), COALESCE(r.payout_weekday, 2)
    INTO v_schedule, v_weekday
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    SELECT COALESCE(min_payout_amount_tzs, 5000), COALESCE(settlement_engine, 'V1')
    INTO v_min_payout, v_active_engine
    FROM public.platform_financial_settings
    LIMIT 1;

    -- 1) Available to pay: settled, not on hold, not yet paid
    SELECT COALESCE(SUM(ms.net_payable_tzs), 0)::BIGINT
    INTO v_available
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.status IN (
          'CALCULATED'::public.merchant_settlement_status_enum,
          'PENDING_APPROVAL'::public.merchant_settlement_status_enum,
          'UNDER_REVIEW'::public.merchant_settlement_status_enum,
          'APPROVED'::public.merchant_settlement_status_enum,
          'PAYOUT_PENDING'::public.merchant_settlement_status_enum
      )
      AND ms.net_payable_tzs > 0;

    -- 2) On hold: ON_HOLD settlements + unsettled RESTAURANT_PAYABLE entries tied to open disputes
    SELECT COALESCE(SUM(ms.net_payable_tzs), 0)::BIGINT
    INTO v_on_hold_settlements
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.status = 'ON_HOLD'::public.merchant_settlement_status_enum
      AND ms.net_payable_tzs > 0;

    SELECT COALESCE(SUM(
        CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
    ), 0)::BIGINT
    INTO v_on_hold_disputes
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
      AND NOT EXISTS (
          SELECT 1
          FROM public.merchant_settlement_items msi
          JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
          WHERE msi.ledger_entry_id = fle.id
            AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
      )
      AND EXISTS (
          SELECT 1 FROM public.financial_disputes fd
          WHERE fd.restaurant_id = p_restaurant_id
            AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
            AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
      );

    v_on_hold := GREATEST(0, v_on_hold_settlements) + GREATEST(0, v_on_hold_disputes);

    -- 3) Pending: unsettled, non-disputed RESTAURANT_PAYABLE entries + positive carry-forward waiting for min payout
    SELECT COALESCE(SUM(
        CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
    ), 0)::BIGINT
    INTO v_unsettled_payable
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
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
      );

    -- Latest carried-out balance from Settlement v2 (positive if below min payout, negative if carried debt)
    SELECT COALESCE(ms.carried_out_balance_tzs, 0)::BIGINT
    INTO v_carried_out_latest
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
    ORDER BY ms.period_end DESC, ms.created_at DESC
    LIMIT 1;

    v_carried_out_latest := COALESCE(v_carried_out_latest, 0);

    -- 4) Owed to MloHub: unsettled RESTAURANT_RECEIVABLE (DEBIT - CREDIT) + negative carry + negative unsettled payable
    SELECT COALESCE(SUM(
        CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
    ), 0)::BIGINT
    INTO v_receivable_net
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

    v_pending := GREATEST(0, v_unsettled_payable) + GREATEST(0, v_carried_out_latest);
    v_owed_to_mlohub := GREATEST(0, v_receivable_net)
        + GREATEST(0, -v_unsettled_payable)
        + GREATEST(0, -v_carried_out_latest);

    v_next_payout_date := public._compute_next_payout_date(v_today_eat, v_schedule, v_weekday);

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'currency', 'TZS',
        'available_tzs', v_available,
        'pending_tzs', v_pending,
        'on_hold_tzs', v_on_hold,
        'owed_to_mlohub_tzs', v_owed_to_mlohub,
        'net_balance_tzs', (v_available + v_pending) - v_owed_to_mlohub,
        'payout_schedule', v_schedule,
        'payout_weekday', v_weekday,
        'next_payout_date', v_next_payout_date,
        'min_payout_amount_tzs', v_min_payout,
        'settlement_engine', v_active_engine,
        'as_of', clock_timestamp(),
        'definitions', jsonb_build_object(
            'available_en', 'Settled earnings ready to be paid out, not on hold.',
            'available_sw', 'Mapato yaliyofungwa na yaliyo tayari kulipwa, bila zuio.',
            'pending_en', 'Captured for orders still in progress or inside the current unsettled period.',
            'pending_sw', 'Malipo ya oda zinazoendelea au za kipindi ambacho hakijafungwa bado.',
            'on_hold_en', 'Held due to an open dispute or admin review.',
            'on_hold_sw', 'Yamezuiliwa kwa sababu ya mgogoro unaoendelea au ukaguzi wa msimamizi.',
            'owed_en', 'Cash-order commission or refund balance owed to MloHub.',
            'owed_sw', 'Kamisheni ya oda za taslimu au salio la marejesho unalodaiwa na MloHub.'
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_balance(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_balance(VARCHAR) TO authenticated, service_role;

-- ============================================================================
-- 6. RESTAURANT STATEMENT RPC (CURSOR-PAGINATED, EXACT RUNNING BALANCE, <= 12 MO)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_restaurant_statement(
    p_restaurant_id VARCHAR(80),
    p_from TIMESTAMPTZ DEFAULT NULL,
    p_to TIMESTAMPTZ DEFAULT NULL,
    p_cursor_at TIMESTAMPTZ DEFAULT NULL,
    p_cursor_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_from TIMESTAMPTZ := COALESCE(p_from, date_trunc('month', clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_to TIMESTAMPTZ := COALESCE(p_to, clock_timestamp());
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_opening_balance BIGINT := 0;
    v_page_start_balance BIGINT := 0;
    v_closing_balance BIGINT := 0;
    v_rows JSONB := '[]'::jsonb;
    v_has_more BOOLEAN := FALSE;
    v_next_cursor_at TIMESTAMPTZ := NULL;
    v_next_cursor_id UUID := NULL;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR NOT public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Finance access required for restaurant statement.';
        END IF;
    END IF;

    IF v_to < v_from THEN
        RAISE EXCEPTION '400 Bad Request: End date must be on or after start date.';
    END IF;

    IF (v_to - v_from) > INTERVAL '366 days' THEN
        RAISE EXCEPTION '400 Bad Request: Statement date range cannot exceed 12 months per request.';
    END IF;

    -- Signed impact:
    --   RESTAURANT_PAYABLE:    CREDIT = +amount, DEBIT = -amount
    --   RESTAURANT_RECEIVABLE: DEBIT  = -amount (increases debt to MloHub), CREDIT = +amount (reduces debt)
    SELECT COALESCE(SUM(
        CASE
            WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
            ELSE
                CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
        END
    ), 0)::BIGINT
    INTO v_opening_balance
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type IN (
          'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
          'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
      )
      AND fle.occurred_at < v_from;

    -- Closing balance at v_to (for the full requested range)
    SELECT v_opening_balance + COALESCE(SUM(
        CASE
            WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
            ELSE
                CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
        END
    ), 0)::BIGINT
    INTO v_closing_balance
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type IN (
          'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
          'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
      )
      AND fle.occurred_at >= v_from
      AND fle.occurred_at <= v_to;

    -- Running balance right before this cursor page
    IF p_cursor_at IS NOT NULL AND p_cursor_id IS NOT NULL THEN
        SELECT v_opening_balance + COALESCE(SUM(
            CASE
                WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                    CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
                ELSE
                    CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
            END
        ), 0)::BIGINT
        INTO v_page_start_balance
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = p_restaurant_id
          AND fle.account_type IN (
              'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
              'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          )
          AND fle.occurred_at >= v_from
          AND fle.occurred_at <= v_to
          AND (fle.occurred_at, fle.id) <= (p_cursor_at, p_cursor_id);
    ELSE
        v_page_start_balance := v_opening_balance;
    END IF;

    WITH page_plus_one AS (
        SELECT
            fle.id,
            fle.occurred_at,
            fle.entry_type::TEXT AS entry_type,
            fle.account_type::TEXT AS account_type,
            fle.direction::TEXT AS direction,
            fle.amount_tzs,
            CASE
                WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                    CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
                ELSE
                    CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
            END AS signed_amount_tzs,
            fle.entity_type,
            fle.entity_id,
            fle.reference_id,
            fle.description,
            ROW_NUMBER() OVER (ORDER BY fle.occurred_at ASC, fle.id ASC) AS rn
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = p_restaurant_id
          AND fle.account_type IN (
              'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
              'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          )
          AND fle.occurred_at >= v_from
          AND fle.occurred_at <= v_to
          AND (
              p_cursor_at IS NULL
              OR p_cursor_id IS NULL
              OR (fle.occurred_at, fle.id) > (p_cursor_at, p_cursor_id)
          )
        ORDER BY fle.occurred_at ASC, fle.id ASC
        LIMIT v_limit + 1
    ),
    bounded AS (
        SELECT
            p.*,
            v_page_start_balance + SUM(p.signed_amount_tzs) OVER (
                ORDER BY p.occurred_at ASC, p.id ASC
                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS running_balance_tzs
        FROM page_plus_one p
        WHERE p.rn <= v_limit
    )
    SELECT
        COALESCE(jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'occurred_at', b.occurred_at,
                'entry_type', b.entry_type,
                'account_type', b.account_type,
                'direction', b.direction,
                'amount_tzs', b.amount_tzs,
                'signed_amount_tzs', b.signed_amount_tzs,
                'running_balance_tzs', b.running_balance_tzs,
                'entity_type', b.entity_type,
                'entity_id', b.entity_id,
                'order_id', CASE WHEN b.entity_type = 'ORDER' THEN b.entity_id ELSE NULL END,
                'reference_id', b.reference_id,
                'description', b.description
            ) ORDER BY b.occurred_at ASC, b.id ASC
        ), '[]'::jsonb),
        EXISTS (SELECT 1 FROM page_plus_one WHERE rn > v_limit),
        (SELECT occurred_at FROM bounded ORDER BY occurred_at DESC, id DESC LIMIT 1),
        (SELECT id FROM bounded ORDER BY occurred_at DESC, id DESC LIMIT 1)
    INTO v_rows, v_has_more, v_next_cursor_at, v_next_cursor_id
    FROM bounded b;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'currency', 'TZS',
        'from_at', v_from,
        'to_at', v_to,
        'opening_balance_tzs', v_opening_balance,
        'closing_balance_tzs', v_closing_balance,
        'has_more', v_has_more,
        'next_cursor_at', CASE WHEN v_has_more THEN v_next_cursor_at ELSE NULL END,
        'next_cursor_id', CASE WHEN v_has_more THEN v_next_cursor_id ELSE NULL END,
        'rows', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_statement(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_statement(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER) TO authenticated, service_role;

-- ============================================================================
-- 7. SETTLEMENT V2 ENGINE (CARRY-FORWARD, MIN PAYOUT, WEEKLY SCHEDULE)
-- ============================================================================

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
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Service role or admin required for calculate_merchant_settlement_v2.';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('settlement_v2:' || p_restaurant_id || ':' || p_period_start::TEXT || ':' || p_period_end::TEXT)
    );

    -- Enforce unique period per restaurant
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

    -- Previous carried balance from most recent prior non-cancelled settlement
    SELECT COALESCE(ms.carried_out_balance_tzs, 0)::BIGINT
    INTO v_carried_in
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.period_end <= p_period_start
      AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
    ORDER BY ms.period_end DESC, ms.created_at DESC
    LIMIT 1;
    v_carried_in := COALESCE(v_carried_in, 0);

    -- Aggregate eligible unsettled RESTAURANT_PAYABLE entries in period
    SELECT
        COALESCE(SUM(fle.amount_tzs) FILTER (
            WHERE fle.entry_type = 'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum
              AND fle.direction = 'CREDIT'
        ), 0)::BIGINT,
        COALESCE(SUM(fle.amount_tzs) FILTER (
            WHERE fle.entry_type IN (
                'REFUND_REVERSAL'::public.financial_entry_type_enum,
                'MERCHANT_REFUND_DEBIT'::public.financial_entry_type_enum
            ) AND fle.direction = 'DEBIT'
        ), 0)::BIGINT,
        COALESCE(SUM(
            CASE
                WHEN fle.entry_type NOT IN (
                    'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                    'REFUND_REVERSAL'::public.financial_entry_type_enum,
                    'MERCHANT_REFUND_DEBIT'::public.financial_entry_type_enum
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

    -- Aggregate eligible unsettled RESTAURANT_RECEIVABLE entries in period (cash commission due)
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

    -- Nothing happened and no carry balance
    IF v_item_count = 0 AND v_carried_in = 0 THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'created', FALSE,
            'reason', 'NO_ACTIVITY'
        );
    END IF;

    -- Weekly restaurants still settle daily, but expected payout date is their scheduled weekday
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

    -- Attach all included payable & receivable ledger entries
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

REVOKE ALL ON FUNCTION public.calculate_merchant_settlement_v2(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_merchant_settlement_v2(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, DATE) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.run_settlements_v2_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_period_start TIMESTAMPTZ := (v_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end TIMESTAMPTZ := ((v_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_active_engine TEXT := 'V1';
    v_rest RECORD;
    v_res JSONB;
    v_created INTEGER := 0;
    v_skipped INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for settlements v2 cron.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') INTO v_active_engine
    FROM public.platform_financial_settings
    LIMIT 1;

    IF COALESCE(v_active_engine, 'V1') <> 'V2' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'skipped_engine', TRUE,
            'active_engine', v_active_engine,
            'settlement_date', v_date,
            'created_count', 0,
            'skipped_count', 0
        );
    END IF;

    FOR v_rest IN
        SELECT DISTINCT r_id AS restaurant_id
        FROM (
            SELECT fle.restaurant_id AS r_id
            FROM public.financial_ledger_entries fle
            WHERE fle.restaurant_id IS NOT NULL
              AND fle.account_type IN (
                  'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
                  'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
              )
              AND fle.occurred_at >= v_period_start
              AND fle.occurred_at < v_period_end
              AND NOT EXISTS (
                  SELECT 1 FROM public.merchant_settlement_items msi WHERE msi.ledger_entry_id = fle.id
              )
            UNION
            SELECT latest.restaurant_id AS r_id
            FROM (
                SELECT DISTINCT ON (ms.restaurant_id)
                    ms.restaurant_id, ms.carried_out_balance_tzs
                FROM public.merchant_settlements ms
                WHERE ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
                  AND ms.period_end <= v_period_start
                ORDER BY ms.restaurant_id, ms.period_end DESC, ms.created_at DESC
            ) latest
            WHERE latest.carried_out_balance_tzs <> 0
        ) candidates
    LOOP
        IF EXISTS (
            SELECT 1 FROM public.merchant_settlements
            WHERE restaurant_id = v_rest.restaurant_id
              AND period_start = v_period_start
              AND period_end = v_period_end
              AND status <> 'CANCELLED'::public.merchant_settlement_status_enum
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_res := public.calculate_merchant_settlement_v2(
            v_rest.restaurant_id, v_period_start, v_period_end, v_date
        );

        IF COALESCE((v_res->>'created')::BOOLEAN, FALSE) THEN
            v_created := v_created + 1;
        ELSE
            v_skipped := v_skipped + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'active_engine', 'V2',
        'settlement_date', v_date,
        'created_count', v_created,
        'skipped_count', v_skipped
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_settlements_v2_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_settlements_v2_job(DATE) TO service_role;

-- ============================================================================
-- 8. TWO-ADMIN MANUAL ADJUSTMENTS & SETTLEMENT ENGINE SWITCH
-- ============================================================================

CREATE OR REPLACE FUNCTION public.request_restaurant_adjustment_secure(
    p_restaurant_id VARCHAR(80),
    p_direction TEXT,
    p_amount_tzs BIGINT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_id UUID;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_direction NOT IN ('CREDIT_RESTAURANT', 'DEBIT_RESTAURANT') THEN
        RAISE EXCEPTION '400 Bad Request: Direction must be CREDIT_RESTAURANT or DEBIT_RESTAURANT.';
    END IF;
    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Adjustment amount must be positive.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: A reason of at least 5 characters is required.';
    END IF;

    INSERT INTO public.restaurant_ledger_adjustments (
        restaurant_id, direction, amount_tzs, reason, requested_by
    ) VALUES (
        p_restaurant_id, p_direction, p_amount_tzs, trim(p_reason), v_uid
    )
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'REQUEST_RESTAURANT_ADJUSTMENT',
        'RESTAURANT_ADJUSTMENT',
        v_id::TEXT,
        jsonb_build_object(
            'restaurant_id', p_restaurant_id,
            'direction', p_direction,
            'amount_tzs', p_amount_tzs,
            'reason', trim(p_reason)
        )
    );

    RETURN jsonb_build_object('success', TRUE, 'adjustment_id', v_id, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_restaurant_adjustment_secure(
    p_adjustment_id UUID,
    p_approve BOOLEAN DEFAULT TRUE,
    p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_adj RECORD;
    v_batch_id UUID;
    v_dir public.financial_direction_enum;
BEGIN
    PERFORM public.require_admin_aal2();

    SELECT * INTO v_adj
    FROM public.restaurant_ledger_adjustments
    WHERE id = p_adjustment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Adjustment % does not exist.', p_adjustment_id;
    END IF;

    IF v_adj.status <> 'PENDING_APPROVAL' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'adjustment_id', v_adj.id,
            'status', v_adj.status,
            'batch_id', v_adj.batch_id,
            'idempotent', TRUE
        );
    END IF;

    IF v_uid IS NOT NULL AND v_adj.requested_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve this ledger adjustment.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.restaurant_ledger_adjustments
        SET status = 'REJECTED',
            approved_by = v_uid,
            approved_at = clock_timestamp(),
            rejection_reason = COALESCE(NULLIF(trim(p_rejection_reason), ''), 'Rejected by second admin')
        WHERE id = p_adjustment_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            COALESCE(v_uid::TEXT, 'service_role'),
            'REJECT_RESTAURANT_ADJUSTMENT',
            'RESTAURANT_ADJUSTMENT',
            p_adjustment_id::TEXT,
            jsonb_build_object('restaurant_id', v_adj.restaurant_id, 'rejection_reason', p_rejection_reason)
        );

        RETURN jsonb_build_object('success', TRUE, 'adjustment_id', p_adjustment_id, 'status', 'REJECTED');
    END IF;

    v_dir := CASE
        WHEN v_adj.direction = 'CREDIT_RESTAURANT' THEN 'CREDIT'::public.financial_direction_enum
        ELSE 'DEBIT'::public.financial_direction_enum
    END;

    v_batch_id := public.post_restaurant_ledger_movement_internal(
        v_adj.restaurant_id,
        'FINANCIAL_ADJUSTMENT'::public.financial_entry_type_enum,
        'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
        v_dir,
        v_adj.amount_tzs,
        'adjustment:' || v_adj.id::TEXT,
        'Admin adjustment: ' || v_adj.reason,
        'ADJUSTMENT',
        v_adj.id::TEXT,
        jsonb_build_object(
            'requested_by', v_adj.requested_by,
            'approved_by', v_uid,
            'reason', v_adj.reason
        )
    );

    UPDATE public.restaurant_ledger_adjustments
    SET status = 'APPROVED',
        approved_by = v_uid,
        approved_at = clock_timestamp(),
        batch_id = v_batch_id
    WHERE id = p_adjustment_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'APPROVE_RESTAURANT_ADJUSTMENT',
        'RESTAURANT_ADJUSTMENT',
        p_adjustment_id::TEXT,
        jsonb_build_object(
            'restaurant_id', v_adj.restaurant_id,
            'direction', v_adj.direction,
            'amount_tzs', v_adj.amount_tzs,
            'batch_id', v_batch_id
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'adjustment_id', p_adjustment_id,
        'status', 'APPROVED',
        'batch_id', v_batch_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.request_settlement_engine_switch_secure(
    p_to_engine TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_current TEXT := 'V1';
    v_id UUID;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_to_engine NOT IN ('V1', 'V2') THEN
        RAISE EXCEPTION '400 Bad Request: Engine must be V1 or V2.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: A reason of at least 5 characters is required.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') INTO v_current
    FROM public.platform_financial_settings
    LIMIT 1;

    IF v_current = p_to_engine THEN
        RAISE EXCEPTION '400 Bad Request: Settlement engine is already %.', p_to_engine;
    END IF;

    INSERT INTO public.settlement_engine_switch_requests (
        from_engine, to_engine, reason, requested_by
    ) VALUES (
        v_current, p_to_engine, trim(p_reason), v_uid
    )
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'REQUEST_SETTLEMENT_ENGINE_SWITCH',
        'PLATFORM_FINANCIAL_SETTINGS',
        v_id::TEXT,
        jsonb_build_object('from_engine', v_current, 'to_engine', p_to_engine, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'request_id', v_id, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_settlement_engine_switch_secure(
    p_request_id UUID,
    p_approve BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req RECORD;
BEGIN
    PERFORM public.require_admin_aal2();

    SELECT * INTO v_req
    FROM public.settlement_engine_switch_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Switch request % does not exist.', p_request_id;
    END IF;

    IF v_req.status <> 'PENDING_APPROVAL' THEN
        RETURN jsonb_build_object('success', TRUE, 'request_id', v_req.id, 'status', v_req.status, 'idempotent', TRUE);
    END IF;

    IF v_uid IS NOT NULL AND v_req.requested_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve switching the settlement engine.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.settlement_engine_switch_requests
        SET status = 'REJECTED', approved_by = v_uid, approved_at = clock_timestamp()
        WHERE id = p_request_id;

        RETURN jsonb_build_object('success', TRUE, 'request_id', p_request_id, 'status', 'REJECTED');
    END IF;

    UPDATE public.platform_financial_settings
    SET settlement_engine = v_req.to_engine;

    UPDATE public.settlement_engine_switch_requests
    SET status = 'APPROVED', approved_by = v_uid, approved_at = clock_timestamp()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'APPROVE_SETTLEMENT_ENGINE_SWITCH',
        'PLATFORM_FINANCIAL_SETTINGS',
        p_request_id::TEXT,
        jsonb_build_object('from_engine', v_req.from_engine, 'to_engine', v_req.to_engine)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'request_id', p_request_id,
        'status', 'APPROVED',
        'active_engine', v_req.to_engine
    );
END;
$$;

REVOKE ALL ON FUNCTION public.request_restaurant_adjustment_secure(VARCHAR, TEXT, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_restaurant_adjustment_secure(VARCHAR, TEXT, BIGINT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_restaurant_adjustment_secure(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_adjustment_secure(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.request_settlement_engine_switch_secure(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_settlement_engine_switch_secure(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_settlement_engine_switch_secure(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_settlement_engine_switch_secure(UUID, BOOLEAN) TO authenticated, service_role;

-- ============================================================================
-- 9. OPENING BALANCES DRY-RUN & IDEMPOTENT APPLY RPC (NEVER RUN IN MIGRATION)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_opening_balances_secure(
    p_dry_run BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rest RECORD;
    v_expected BIGINT;
    v_ledger BIGINT;
    v_gap BIGINT;
    v_already_applied BOOLEAN;
    v_batch_id UUID;
    v_reason TEXT;
    v_rows JSONB := '[]'::jsonb;
    v_total_rest INTEGER := 0;
    v_gap_count INTEGER := 0;
    v_applied_count INTEGER := 0;
BEGIN
    IF COALESCE(p_dry_run, TRUE) THEN
        IF auth.role() IS DISTINCT FROM 'service_role'
           AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
           AND NOT public.is_admin(v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Admin access required for opening balance dry-run.';
        END IF;
    ELSE
        PERFORM public.require_admin_aal2();
    END IF;

    FOR v_rest IN
        SELECT r.id, r.name
        FROM public.restaurants r
        ORDER BY r.name ASC
    LOOP
        v_total_rest := v_total_rest + 1;

        -- Expected cumulative restaurant net from historical orders minus completed refunds minus paid settlements
        SELECT
            COALESCE((
                SELECT SUM(COALESCE(ofs.restaurant_net_payable_tzs, o.subtotal_tzs))
                FROM public.orders o
                LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
                WHERE o.restaurant_id = v_rest.id
                  AND o.payment_status = 'SUCCESS'
                  AND o.status <> 'CANCELLED'
            ), 0)::BIGINT
            - COALESCE((
                SELECT SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs))
                FROM public.refund_requests rr
                WHERE rr.restaurant_id = v_rest.id
                  AND rr.status IN (
                      'REFUNDED'::public.refund_status_enum,
                      'PARTIALLY_REFUNDED'::public.refund_status_enum
                  )
                  AND rr.responsibility = 'RESTAURANT'::public.refund_responsibility_enum
            ), 0)::BIGINT
            - COALESCE((
                SELECT SUM(ms.net_payable_tzs)
                FROM public.merchant_settlements ms
                WHERE ms.restaurant_id = v_rest.id
                  AND ms.status = 'PAID'::public.merchant_settlement_status_enum
            ), 0)::BIGINT
        INTO v_expected;

        -- Current ledger net across RESTAURANT_PAYABLE and RESTAURANT_RECEIVABLE
        SELECT COALESCE(SUM(
            CASE
                WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                    CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
                ELSE
                    CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
            END
        ), 0)::BIGINT
        INTO v_ledger
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_rest.id
          AND fle.account_type IN (
              'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
              'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          );

        v_gap := v_expected - v_ledger;

        SELECT EXISTS (
            SELECT 1 FROM public.financial_posting_batches
            WHERE idempotency_key = 'opening_balance:' || v_rest.id
        ) INTO v_already_applied;

        IF v_gap = 0 THEN
            v_reason := 'IN_SYNC';
        ELSIF v_already_applied THEN
            v_reason := 'ALREADY_APPLIED';
        ELSIF v_gap > 0 THEN
            v_reason := 'PRE_LEDGER_PAYABLE_GAP';
        ELSE
            v_reason := 'PRE_LEDGER_RECEIVABLE_GAP';
        END IF;

        IF v_gap <> 0 THEN
            v_gap_count := v_gap_count + 1;
        END IF;

        v_batch_id := NULL;
        IF NOT COALESCE(p_dry_run, TRUE) AND v_gap <> 0 AND NOT v_already_applied THEN
            v_batch_id := public.post_restaurant_ledger_movement_internal(
                v_rest.id,
                'OPENING_BALANCE'::public.financial_entry_type_enum,
                CASE WHEN v_gap > 0
                    THEN 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
                    ELSE 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
                END,
                CASE WHEN v_gap > 0
                    THEN 'CREDIT'::public.financial_direction_enum
                    ELSE 'DEBIT'::public.financial_direction_enum
                END,
                ABS(v_gap),
                'opening_balance:' || v_rest.id,
                'Opening balance reconciliation (' || v_reason || ')',
                'OPENING_BALANCE',
                v_rest.id,
                jsonb_build_object(
                    'expected_net_tzs', v_expected,
                    'ledger_net_tzs', v_ledger,
                    'gap_tzs', v_gap
                )
            );
            v_applied_count := v_applied_count + 1;
        END IF;

        v_rows := v_rows || jsonb_build_array(
            jsonb_build_object(
                'restaurant_id', v_rest.id,
                'restaurant_name', v_rest.name,
                'expected_net_tzs', v_expected,
                'ledger_net_tzs', v_ledger,
                'gap_tzs', v_gap,
                'reason', v_reason,
                'already_applied', v_already_applied,
                'batch_id', v_batch_id
            )
        );
    END LOOP;

    IF NOT COALESCE(p_dry_run, TRUE) THEN
        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            COALESCE(v_uid::TEXT, 'service_role'),
            'APPLY_OPENING_BALANCES',
            'FINANCIAL_LEDGER',
            'opening_balances',
            jsonb_build_object(
                'restaurant_count', v_total_rest,
                'gap_count', v_gap_count,
                'applied_count', v_applied_count
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'dry_run', COALESCE(p_dry_run, TRUE),
        'restaurant_count', v_total_rest,
        'gap_count', v_gap_count,
        'applied_count', v_applied_count,
        'rows', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_opening_balances_secure(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_opening_balances_secure(BOOLEAN) TO authenticated, service_role;

-- ============================================================================
-- 10. ADMIN RESTAURANT BALANCES OVERVIEW & PAYOUT SCHEDULE UPDATE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_restaurant_balances(
    p_sort TEXT DEFAULT 'OWED_TO_MLOHUB',
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 250);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_active_engine TEXT := 'V1';
    v_min_payout BIGINT := 5000;
    v_rows JSONB := '[]'::jsonb;
    v_pending_adjustments JSONB := '[]'::jsonb;
    v_pending_switches JSONB := '[]'::jsonb;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
       AND NOT public.is_admin(v_uid) THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1'), COALESCE(min_payout_amount_tzs, 5000)
    INTO v_active_engine, v_min_payout
    FROM public.platform_financial_settings
    LIMIT 1;

    WITH computed AS (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            public.get_restaurant_balance(r.id) AS bal
        FROM public.restaurants r
    ),
    shaped AS (
        SELECT
            c.restaurant_id,
            c.restaurant_name,
            COALESCE((c.bal->>'available_tzs')::BIGINT, 0) AS available_tzs,
            COALESCE((c.bal->>'pending_tzs')::BIGINT, 0) AS pending_tzs,
            COALESCE((c.bal->>'on_hold_tzs')::BIGINT, 0) AS on_hold_tzs,
            COALESCE((c.bal->>'owed_to_mlohub_tzs')::BIGINT, 0) AS owed_to_mlohub_tzs,
            COALESCE((c.bal->>'net_balance_tzs')::BIGINT, 0) AS net_balance_tzs,
            COALESCE(c.bal->>'payout_schedule', 'DAILY') AS payout_schedule,
            COALESCE((c.bal->>'payout_weekday')::SMALLINT, 2) AS payout_weekday,
            c.bal->>'next_payout_date' AS next_payout_date
        FROM computed c
    ),
    ordered AS (
        SELECT *
        FROM shaped
        ORDER BY
            CASE WHEN p_sort = 'OWED_TO_MLOHUB' THEN owed_to_mlohub_tzs END DESC NULLS LAST,
            CASE WHEN p_sort = 'OWED_TO_RESTAURANT' THEN (available_tzs + pending_tzs) END DESC NULLS LAST,
            CASE WHEN p_sort = 'ON_HOLD' THEN on_hold_tzs END DESC NULLS LAST,
            restaurant_name ASC
        LIMIT v_limit OFFSET v_offset
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(ordered)), '[]'::jsonb)
    INTO v_rows
    FROM ordered;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', a.id,
            'restaurant_id', a.restaurant_id,
            'restaurant_name', r.name,
            'direction', a.direction,
            'amount_tzs', a.amount_tzs,
            'reason', a.reason,
            'status', a.status,
            'requested_by', a.requested_by,
            'requested_at', a.requested_at
        ) ORDER BY a.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_adjustments
    FROM public.restaurant_ledger_adjustments a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    WHERE a.status = 'PENDING_APPROVAL';

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', s.id,
            'from_engine', s.from_engine,
            'to_engine', s.to_engine,
            'reason', s.reason,
            'status', s.status,
            'requested_by', s.requested_by,
            'requested_at', s.requested_at
        ) ORDER BY s.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_switches
    FROM public.settlement_engine_switch_requests s
    WHERE s.status = 'PENDING_APPROVAL';

    RETURN jsonb_build_object(
        'active_engine', v_active_engine,
        'min_payout_amount_tzs', v_min_payout,
        'sort', p_sort,
        'rows', v_rows,
        'pending_adjustments', v_pending_adjustments,
        'pending_engine_switches', v_pending_switches
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_restaurant_balances(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_restaurant_balances(TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_restaurant_payout_schedule_secure(
    p_restaurant_id VARCHAR(80),
    p_schedule TEXT,
    p_weekday SMALLINT DEFAULT 2
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_owner BOOLEAN := FALSE;
    v_owner_id UUID;
    v_rest_name TEXT;
    v_today_eat DATE := (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_next_date DATE;
BEGIN
    IF p_schedule NOT IN ('DAILY', 'WEEKLY') THEN
        RAISE EXCEPTION '400 Bad Request: Schedule must be DAILY or WEEKLY.';
    END IF;
    IF p_weekday IS NULL OR p_weekday < 0 OR p_weekday > 6 THEN
        RAISE EXCEPTION '400 Bad Request: Weekday must be between 0 (Sunday) and 6 (Saturday).';
    END IF;

    SELECT r.owner_id, r.name INTO v_owner_id, v_rest_name
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL THEN
            RAISE EXCEPTION '401 Unauthorized: Authentication required.';
        END IF;

        v_is_owner := (v_owner_id = v_uid) OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id
              AND rm.user_id = v_uid
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
        );

        IF NOT v_is_owner THEN
            PERFORM public.require_admin_aal2();
        END IF;
    END IF;

    UPDATE public.restaurants
    SET payout_schedule = p_schedule,
        payout_weekday = p_weekday
    WHERE id = p_restaurant_id;

    v_next_date := public._compute_next_payout_date(v_today_eat, p_schedule, p_weekday);

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'UPDATE_PAYOUT_SCHEDULE',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'payout_schedule', p_schedule,
            'payout_weekday', p_weekday,
            'effective_from', 'NEXT_SETTLEMENT',
            'next_payout_date', v_next_date
        )
    );

    -- Notify owner (in-app notification)
    IF v_owner_id IS NOT NULL THEN
        INSERT INTO public.notifications (
            user_id, type, category,
            title_en, title_sw,
            message_en, message_sw,
            restaurant_id, action_type, data
        ) VALUES (
            v_owner_id,
            'PAYOUT_SCHEDULE_UPDATED',
            'SYSTEM',
            'Payout schedule updated',
            'Ratiba ya malipo imesasishwa',
            'Your payout schedule for ' || COALESCE(v_rest_name, 'your restaurant') || ' is now ' || p_schedule || ' (effective from the next settlement).',
            'Ratiba yako ya malipo kwa ' || COALESCE(v_rest_name, 'mgahawa wako') || ' sasa ni ' ||
                CASE WHEN p_schedule = 'WEEKLY' THEN 'Kila wiki' ELSE 'Kila siku' END ||
                ' (itaanza kwenye kufunga hesabu kunakofuata).',
            p_restaurant_id,
            'OPEN_EARNINGS',
            jsonb_build_object('payout_schedule', p_schedule, 'payout_weekday', p_weekday, 'next_payout_date', v_next_date)
        );
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'payout_schedule', p_schedule,
        'payout_weekday', p_weekday,
        'next_payout_date', v_next_date
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_restaurant_payout_schedule_secure(VARCHAR, TEXT, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_restaurant_payout_schedule_secure(VARCHAR, TEXT, SMALLINT) TO authenticated, service_role;
