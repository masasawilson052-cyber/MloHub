-- ============================================================================
-- P5-0 HOTFIX: guards that never fired inside SECURITY DEFINER functions
--
-- Inside a SECURITY DEFINER function current_user is the function OWNER
-- (postgres), never the caller, so "current_user NOT IN ('postgres', ...)" is
-- always false and the whole guard was skipped. Proven on staging 2026-12-14:
--   * a signed-in non-admin without MFA could run admin money readers;
--   * a restaurant owner could directly UPDATE is_verified, is_published,
--     seller_tier and owner_id on public.restaurants.
--
-- Every function below is its latest definition with ONLY the guard changed:
--   1. Guard trigger      -> SECURITY INVOKER, so current_user is the caller.
--   2. Admin readers      -> service_role JWT, or is_admin(auth.uid()).
--   3. Jobs               -> service_role JWT, or the scheduler (no JWT at all).
--   4. Internal helpers   -> no role test: user-facing RPCs call them with the
--                            user's JWT. Their protection is the revoked EXECUTE.
-- scripts/check-definer-guards.sql (db-replay) stops the pattern coming back.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. One rule for background jobs
-- pg_cron connects as postgres with no JWT, so auth.uid() and auth.role() are
-- both NULL. PostgREST always sets a role claim, so an API caller never matches.
-- Use ONLY in functions whose EXECUTE is revoked from anon and authenticated.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_service_or_scheduler()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(auth.role() = 'service_role', FALSE)
        OR (auth.uid() IS NULL AND auth.role() IS NULL);
$$;

REVOKE ALL ON FUNCTION public.is_service_or_scheduler() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_service_or_scheduler() TO service_role;

-- ----------------------------------------------------------------------------
-- 1. Guard trigger on public.restaurants: run as the caller
-- ----------------------------------------------------------------------------
-- Source: 20260928000600_restaurant_authority_verification_closure.sql:57
CREATE OR REPLACE FUNCTION public.protect_restaurant_authority_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    /*
     * SECURITY INVOKER on purpose: current_user must be the real caller.
     * SECURITY DEFINER RPCs update as their owner (postgres) and may change
     * lifecycle fields; direct updates by signed-in members may not.
     */
    IF current_user NOT IN ('postgres', 'service_role')
       AND NOT public.is_admin(auth.uid()) THEN

        IF NEW.owner_id
              IS DISTINCT FROM OLD.owner_id
        OR NEW.is_verified
              IS DISTINCT FROM OLD.is_verified
        OR NEW.verification_status
              IS DISTINCT FROM OLD.verification_status
        OR NEW.launch_status
              IS DISTINCT FROM OLD.launch_status
        OR NEW.is_published
              IS DISTINCT FROM OLD.is_published
        OR NEW.seller_tier
              IS DISTINCT FROM OLD.seller_tier
        OR NEW.archived_at
              IS DISTINCT FROM OLD.archived_at
        OR NEW.archive_reason
              IS DISTINCT FROM OLD.archive_reason
        THEN
            RAISE EXCEPTION
              '403 Forbidden: restaurant lifecycle fields are server-authoritative';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Admin readers
-- ----------------------------------------------------------------------------
-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql:1679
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

-- Source: 20261214000007_p4_2_cash_on_delivery.sql:1807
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

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql:756
CREATE OR REPLACE FUNCTION public.get_admin_money_out_queue(
    p_status TEXT DEFAULT 'ALL',
    p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 250);
    v_settings JSONB;
    v_items JSONB;
    v_batches JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(v_uid) THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT jsonb_build_object(
        'payout_mode', COALESCE(payout_mode, 'MANUAL'),
        'selcom_payout_contract_verified', COALESCE(selcom_payout_contract_verified, FALSE),
        'payouts_paused_for_reconciliation', COALESCE(payouts_paused_for_reconciliation, FALSE),
        'payouts_paused_reason', payouts_paused_reason
    )
    INTO v_settings
    FROM public.platform_financial_settings LIMIT 1;

    WITH unified AS (
        SELECT
            'MERCHANT_PAYOUT'::TEXT AS kind,
            ms.id::TEXT AS source_id,
            ms.reference AS reference,
            ms.status::TEXT AS status,
            ms.net_payable_tzs AS amount_tzs,
            r.name AS recipient_name,
            COALESCE(d.provider || ' ' || d.masked_account_identifier, 'No verified destination') AS destination_label,
            ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - ms.created_at)) / 3600.0, 1) AS age_hours,
            ms.approved_by::TEXT AS approved_by,
            ms.created_at
        FROM public.merchant_settlements ms
        JOIN public.restaurants r ON r.id = ms.restaurant_id
        LEFT JOIN public.merchant_payout_destinations d
            ON d.restaurant_id = ms.restaurant_id AND d.is_default = TRUE
        WHERE ms.status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYOUT_PENDING', 'ON_HOLD')
          AND ms.net_payable_tzs > 0
        UNION ALL
        SELECT
            'CUSTOMER_REFUND'::TEXT AS kind,
            rr.id::TEXT AS source_id,
            COALESCE(rr.provider_refund_reference, 'REF-' || LEFT(rr.id::TEXT, 8)) AS reference,
            rr.status::TEXT AS status,
            COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs) AS amount_tzs,
            COALESCE(pr.full_name, 'Customer') AS recipient_name,
            COALESCE(public._mask_phone_for_receipt(COALESCE(rr.alt_payout_phone, pay.phone_number)), 'Mobile money') AS destination_label,
            ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - rr.requested_at)) / 3600.0, 1) AS age_hours,
            rr.reviewed_by::TEXT AS approved_by,
            rr.requested_at AS created_at
        FROM public.refund_requests rr
        LEFT JOIN public.profiles pr ON pr.id = rr.customer_user_id
        LEFT JOIN public.payments pay ON pay.id = rr.payment_id
        WHERE rr.status IN ('APPROVED', 'PROVIDER_PROCESSING', 'FAILED', 'MANUAL_ACTION_REQUIRED')
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(u) ORDER BY u.created_at ASC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM unified
        WHERE p_status = 'ALL' OR status = p_status
        ORDER BY created_at ASC
        LIMIT v_limit
    ) u;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', b.id, 'batch_reference', b.batch_reference, 'status', b.status,
            'item_count', b.item_count, 'total_amount_tzs', b.total_amount_tzs,
            'prepared_by', b.prepared_by, 'prepared_at', b.prepared_at,
            'approved_by', b.approved_by, 'approved_at', b.approved_at,
            'exported_at', b.exported_at
        ) ORDER BY b.prepared_at DESC
    ), '[]'::jsonb)
    INTO v_batches
    FROM (SELECT * FROM public.manual_payout_batches ORDER BY prepared_at DESC LIMIT 20) b;

    RETURN jsonb_build_object('settings', v_settings, 'queue', v_items, 'batches', v_batches);
END;
$$;

-- Source: 20261214000005_p4_1_safe_opening_balances.sql:22
CREATE OR REPLACE FUNCTION public.compute_opening_balances_secure(
    p_dry_run BOOLEAN DEFAULT TRUE,
    p_restaurant_ids VARCHAR(80)[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_env_name TEXT := 'production';
    v_rest RECORD;
    v_counted_orders INTEGER;
    v_expected_sales BIGINT;
    v_refunds_sent BIGINT;
    v_paid_settlements BIGINT;
    v_needs_review_count INTEGER;
    v_needs_review_ids JSONB;
    v_expected BIGINT;
    v_ledger BIGINT;
    v_gap BIGINT;
    v_already_applied BOOLEAN;
    v_batch_id UUID;
    v_reason TEXT;
    v_rows JSONB := '[]'::jsonb;
    v_total_rest INTEGER := 0;
    v_gap_count INTEGER := 0;
    v_review_rest_count INTEGER := 0;
    v_applied_count INTEGER := 0;
BEGIN
    IF COALESCE(p_dry_run, TRUE) THEN
        IF auth.role() IS DISTINCT FROM 'service_role'
           AND NOT public.is_admin(v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Admin access required for opening balance dry-run.';
        END IF;
    ELSE
        PERFORM public.require_admin_aal2();
        IF p_restaurant_ids IS NULL OR COALESCE(array_length(p_restaurant_ids, 1), 0) = 0 THEN
            RAISE EXCEPTION '400 Bad Request: p_restaurant_ids is required when applying opening balances (apply-all is forbidden).';
        END IF;
    END IF;

    SELECT COALESCE(environment_name, 'production')
    INTO v_env_name
    FROM public.platform_financial_settings
    LIMIT 1;
    v_env_name := COALESCE(v_env_name, 'production');

    FOR v_rest IN
        SELECT r.id, r.name
        FROM public.restaurants r
        WHERE p_restaurant_ids IS NULL OR r.id = ANY(p_restaurant_ids)
        ORDER BY r.name ASC
    LOOP
        v_total_rest := v_total_rest + 1;

        -- 1) Verified captured orders with an authoritative financial snapshot (NEVER fallback to subtotal)
        SELECT
            COUNT(*)::INTEGER,
            COALESCE(SUM(ofs.restaurant_net_payable_tzs), 0)::BIGINT
        INTO v_counted_orders, v_expected_sales
        FROM public.orders o
        JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
        WHERE o.restaurant_id = v_rest.id
          AND o.status <> 'CANCELLED'
          AND EXISTS (
              SELECT 1
              FROM public.payments p
              WHERE p.order_id = o.id
                AND p.status = 'SUCCESS'
                AND p.webhook_verified = TRUE
                AND (
                    lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                    OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                )
          );

        -- 2) Orders needing manual review:
        --    (a) captured payment exists, but no order_financial_snapshots row
        --    (b) order.payment_status = 'SUCCESS', but no verified captured payment row
        WITH flagged AS (
            SELECT o.id
            FROM public.orders o
            WHERE o.restaurant_id = v_rest.id
              AND o.status <> 'CANCELLED'
              AND (
                  (
                      EXISTS (
                          SELECT 1
                          FROM public.payments p
                          WHERE p.order_id = o.id
                            AND p.status = 'SUCCESS'
                            AND p.webhook_verified = TRUE
                            AND (
                                lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                                OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                            )
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM public.order_financial_snapshots ofs WHERE ofs.order_id = o.id
                      )
                  )
                  OR (
                      o.payment_status = 'SUCCESS'
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.payments p
                          WHERE p.order_id = o.id
                            AND p.status = 'SUCCESS'
                            AND p.webhook_verified = TRUE
                            AND (
                                lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                                OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                            )
                      )
                  )
              )
            ORDER BY o.created_at DESC, o.id ASC
        )
        SELECT
            COUNT(*)::INTEGER,
            COALESCE((SELECT jsonb_agg(f2.id) FROM (SELECT id FROM flagged LIMIT 20) f2), '[]'::jsonb)
        INTO v_needs_review_count, v_needs_review_ids
        FROM flagged;

        -- 3) Refunds subtracted ONLY when actually sent (provider ref or sent/confirmed timestamp), restaurant responsibility
        SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)::BIGINT
        INTO v_refunds_sent
        FROM public.refund_requests rr
        WHERE rr.restaurant_id = v_rest.id
          AND rr.responsibility = 'RESTAURANT'::public.refund_responsibility_enum
          AND rr.status IN (
              'REFUNDED'::public.refund_status_enum,
              'PARTIALLY_REFUNDED'::public.refund_status_enum
          )
          AND (
              NULLIF(trim(COALESCE(rr.provider_refund_reference, '')), '') IS NOT NULL
              OR rr.sent_to_provider_at IS NOT NULL
              OR rr.confirmed_by_provider_at IS NOT NULL
          );

        -- 4) Paid settlements
        SELECT COALESCE(SUM(ms.net_payable_tzs), 0)::BIGINT
        INTO v_paid_settlements
        FROM public.merchant_settlements ms
        WHERE ms.restaurant_id = v_rest.id
          AND ms.status = 'PAID'::public.merchant_settlement_status_enum;

        v_expected := v_expected_sales - v_refunds_sent - v_paid_settlements;

        -- 5) Current ledger net across RESTAURANT_PAYABLE and RESTAURANT_RECEIVABLE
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

        IF v_needs_review_count > 0 THEN
            v_reason := 'NEEDS_REVIEW';
            v_review_rest_count := v_review_rest_count + 1;
        ELSIF v_gap = 0 THEN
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
        IF NOT COALESCE(p_dry_run, TRUE) THEN
            IF v_needs_review_count > 0 THEN
                RAISE EXCEPTION '409 Conflict: Restaurant % has % order(s) needing review; resolve before applying opening balance.',
                    v_rest.id, v_needs_review_count;
            END IF;

            IF v_gap <> 0 AND NOT v_already_applied THEN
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
                        'counted_orders', v_counted_orders,
                        'expected_net_tzs', v_expected,
                        'ledger_net_tzs', v_ledger,
                        'gap_tzs', v_gap
                    )
                );
                v_applied_count := v_applied_count + 1;
            END IF;
        END IF;

        v_rows := v_rows || jsonb_build_array(
            jsonb_build_object(
                'restaurant_id', v_rest.id,
                'restaurant_name', v_rest.name,
                'counted_orders', v_counted_orders,
                'needs_review_orders', v_needs_review_count,
                'needs_review_order_ids', v_needs_review_ids,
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
                'environment_name', v_env_name,
                'restaurant_ids', p_restaurant_ids,
                'restaurant_count', v_total_rest,
                'gap_count', v_gap_count,
                'applied_count', v_applied_count
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'dry_run', COALESCE(p_dry_run, TRUE),
        'environment_name', v_env_name,
        'restaurant_count', v_total_rest,
        'gap_count', v_gap_count,
        'needs_review_restaurants', v_review_rest_count,
        'applied_count', v_applied_count,
        'rows', v_rows
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Background jobs (EXECUTE revoked from anon and authenticated)
-- ----------------------------------------------------------------------------
-- Source: 20261202000001_restaurant_order_alerts_push_and_sms.sql:149
CREATE OR REPLACE FUNCTION public.get_unaccepted_paid_orders_for_sms(
    p_min_age_minutes INTEGER DEFAULT 3
)
RETURNS TABLE (
    order_id VARCHAR(80),
    order_number VARCHAR(50),
    total_tzs INTEGER,
    restaurant_id VARCHAR(80),
    branch_id VARCHAR(80),
    paid_at TIMESTAMPTZ,
    owner_user_id UUID,
    owner_phone VARCHAR(50),
    owner_phone_verified BOOLEAN,
    owner_language VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    RETURN QUERY
    WITH paid_orders AS (
        SELECT
            o.id AS order_id,
            o.order_number,
            o.total_tzs,
            o.restaurant_id,
            o.branch_id,
            MAX(COALESCE(p.paid_at, p.created_at)) AS paid_at,
            COALESCE(
                r.owner_id,
                (
                    SELECT rm.user_id
                    FROM public.restaurant_members rm
                    WHERE rm.restaurant_id = o.restaurant_id
                      AND rm.role = 'OWNER'
                      AND rm.is_active = TRUE
                    ORDER BY rm.is_primary_owner DESC NULLS LAST, rm.created_at ASC
                    LIMIT 1
                )
            ) AS resolved_owner_id
        FROM public.orders o
        JOIN public.payments p
          ON p.order_id = o.id
         AND p.status = 'SUCCESS'
        JOIN public.restaurants r
          ON r.id = o.restaurant_id
        WHERE o.status = 'PENDING'
          AND o.payment_status = 'SUCCESS'
          AND NOT EXISTS (
              SELECT 1
              FROM public.sms_logs sl
              WHERE sl.dedupe_key = 'order_ignored_3m:' || o.id
          )
        GROUP BY o.id, o.order_number, o.total_tzs, o.restaurant_id, o.branch_id, r.owner_id
    )
    SELECT
        po.order_id::VARCHAR(80),
        po.order_number::VARCHAR(50),
        po.total_tzs::INTEGER,
        po.restaurant_id::VARCHAR(80),
        po.branch_id::VARCHAR(80),
        po.paid_at::TIMESTAMPTZ,
        po.resolved_owner_id::UUID AS owner_user_id,
        pr.phone::VARCHAR(50) AS owner_phone,
        COALESCE(pr.is_phone_verified, FALSE)::BOOLEAN AS owner_phone_verified,
        COALESCE(pr.language, 'sw')::VARCHAR(10) AS owner_language
    FROM paid_orders po
    LEFT JOIN public.profiles pr ON pr.id = po.resolved_owner_id
    WHERE po.paid_at <= clock_timestamp() - make_interval(mins => GREATEST(1, COALESCE(p_min_age_minutes, 3)))
      AND po.paid_at >= clock_timestamp() - INTERVAL '24 hours'
    ORDER BY po.paid_at ASC
    LIMIT 25;
END;
$$;

-- Source: 20261214000008_p4_2_cash_portal_and_ops_visibility.sql:618
CREATE OR REPLACE FUNCTION public.auto_cancel_unaccepted_orders()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_auto_pause_threshold INTEGER := 2;
    v_cand RECORD;
    v_order RECORD;
    v_branch RECORD;
    v_refund_id UUID;
    v_new_missed INTEGER;
    v_cancelled_count INTEGER := 0;
    v_paused_count INTEGER := 0;
    v_error_count INTEGER := 0;
    v_cancelled_ids TEXT[] := ARRAY[]::TEXT[];
    v_paused_branches TEXT[] := ARRAY[]::TEXT[];
    v_branch_was_open_at_deadline BOOLEAN;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    SELECT COALESCE(auto_pause_after_missed, 2)
    INTO v_auto_pause_threshold
    FROM public.platform_operational_settings
    WHERE id = TRUE;
    v_auto_pause_threshold := GREATEST(1, COALESCE(v_auto_pause_threshold, 2));

    FOR v_cand IN
        SELECT id
        FROM public.orders
        WHERE status = 'PENDING'
          AND payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
          AND accept_by_at IS NOT NULL
          AND accept_by_at <= v_now
        ORDER BY accept_by_at ASC
        LIMIT 50
    LOOP
        -- Atomic per-order sub-transaction: never cancel without refund or vice versa
        BEGIN
            SELECT * INTO v_order
            FROM public.orders
            WHERE id = v_cand.id
            FOR UPDATE SKIP LOCKED;

            IF NOT FOUND THEN
                CONTINUE;
            END IF;

            -- Re-verify under lock (protects against race with transition_restaurant_order)
            IF v_order.status <> 'PENDING'
               OR v_order.payment_status NOT IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
               OR v_order.accept_by_at IS NULL
               OR v_order.accept_by_at > v_now THEN
                CONTINUE;
            END IF;

            -- Set SYSTEM cancellation_source first so refund helper derives PLATFORM responsibility
            UPDATE public.orders
            SET cancellation_source = 'SYSTEM'
            WHERE id = v_order.id;

            IF v_order.payment_status = 'SUCCESS'::public.payment_status_enum THEN
                SELECT (public.request_refund_restaurant_cancel_secure(
                    v_order.id, NULL, 'NOT_ACCEPTED_IN_TIME'
                )->>'refund_request_id')::UUID
                INTO v_refund_id;

                IF v_refund_id IS NULL THEN
                    RAISE EXCEPTION 'Could not record SYSTEM cancellation refund for paid order %', v_order.id;
                END IF;
            END IF;

            UPDATE public.orders
            SET status = 'CANCELLED',
                cancelled_at = clock_timestamp(),
                cancellation_source = 'SYSTEM',
                cancellation_reason = 'NOT_ACCEPTED_IN_TIME',
                updated_at = clock_timestamp()
            WHERE id = v_order.id;

            INSERT INTO public.order_operational_events (
                order_id, restaurant_id, branch_id, event_type,
                actor_user_id, actor_role, reason_code, event_details, created_at
            ) VALUES (
                v_order.id, v_order.restaurant_id, v_order.branch_id,
                'ORDER_STATUS_CANCELLED', NULL, 'SYSTEM', 'NOT_ACCEPTED_IN_TIME',
                jsonb_build_object(
                    'from_status', 'PENDING',
                    'to_status', 'CANCELLED',
                    'cancellation_source', 'SYSTEM',
                    'cancellation_reason', 'NOT_ACCEPTED_IN_TIME',
                    'refund_request_id', v_refund_id,
                    'accept_by_at', v_order.accept_by_at
                ),
                clock_timestamp()
            );

            INSERT INTO public.restaurant_operational_audit_logs (
                restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
                before_state, after_state
            ) VALUES (
                v_order.restaurant_id,
                v_order.branch_id,
                'SYSTEM_AUTO_CANCEL_UNACCEPTED',
                NULL,
                'SYSTEM',
                'NOT_ACCEPTED_IN_TIME',
                jsonb_build_object('order_id', v_order.id, 'status', 'PENDING'),
                jsonb_build_object(
                    'order_id', v_order.id,
                    'status', 'CANCELLED',
                    'cancellation_source', 'SYSTEM',
                    'refund_request_id', v_refund_id,
                    'accept_by_at', v_order.accept_by_at
                )
            );

            -- Count miss ONLY if branch was OPEN or BUSY at accept_by_at
            IF v_order.branch_id IS NOT NULL THEN
                SELECT * INTO v_branch
                FROM public.restaurant_branches
                WHERE id = v_order.branch_id
                FOR UPDATE;

                IF FOUND THEN
                    v_branch_was_open_at_deadline := (v_branch.operational_mode IN ('OPEN', 'BUSY'));

                    IF v_branch_was_open_at_deadline THEN
                        v_new_missed := COALESCE(v_branch.consecutive_missed_orders, 0) + 1;

                        IF v_new_missed >= v_auto_pause_threshold THEN
                            UPDATE public.restaurant_branches
                            SET operational_mode = 'PAUSED',
                                pause_reason = 'MISSED_ORDERS',
                                paused_until = NULL,
                                consecutive_missed_orders = v_new_missed,
                                updated_at = clock_timestamp()
                            WHERE id = v_branch.id;

                            INSERT INTO public.restaurant_operational_audit_logs (
                                restaurant_id, branch_id, action, actor_user_id, reason,
                                before_state, after_state
                            ) VALUES (
                                v_branch.restaurant_id,
                                v_branch.id,
                                'AUTO_PAUSE_MISSED_ORDERS',
                                NULL,
                                'MISSED_ORDERS',
                                jsonb_build_object('operational_mode', v_branch.operational_mode, 'consecutive_missed_orders', v_branch.consecutive_missed_orders),
                                jsonb_build_object('operational_mode', 'PAUSED', 'pause_reason', 'MISSED_ORDERS', 'consecutive_missed_orders', v_new_missed)
                            );

                            PERFORM public.emit_notification_event(
                                p_event_type := 'BRANCH_AUTO_PAUSED'::public.notification_event_type_enum,
                                p_aggregate_type := 'BRANCH',
                                p_aggregate_id := v_branch.id::TEXT,
                                p_payload := jsonb_build_object(
                                    'restaurant_id', v_branch.restaurant_id,
                                    'branch_id', v_branch.id,
                                    'branch_name', v_branch.name,
                                    'missed_count', v_new_missed,
                                    'order_id', v_order.id,
                                    'order_number', v_order.order_number
                                ),
                                p_priority := 'HIGH'::public.notification_priority_enum,
                                p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
                            );

                            v_paused_count := v_paused_count + 1;
                            v_paused_branches := array_append(v_paused_branches, v_branch.id::TEXT);
                        ELSE
                            UPDATE public.restaurant_branches
                            SET consecutive_missed_orders = v_new_missed,
                                updated_at = clock_timestamp()
                            WHERE id = v_branch.id;
                        END IF;
                    END IF;
                END IF;
            END IF;

            v_cancelled_count := v_cancelled_count + 1;
            v_cancelled_ids := array_append(v_cancelled_ids, v_order.id);
        EXCEPTION WHEN OTHERS THEN
            v_error_count := v_error_count + 1;
            RAISE WARNING '[auto_cancel_unaccepted_orders] Failed processing order %: %', v_cand.id, SQLERRM;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'cancelled_count', v_cancelled_count,
        'paused_count', v_paused_count,
        'error_count', v_error_count,
        'cancelled_order_ids', v_cancelled_ids,
        'paused_branch_ids', v_paused_branches
    );
END;
$$;

-- Source: 20261202000005_kitchen_honest_ready_delay_and_busy_auto_off.sql:566
CREATE OR REPLACE FUNCTION public.expire_branch_busy_modes()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_branch RECORD;
    v_expired_count INTEGER := 0;
    v_expired_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    FOR v_branch IN
        SELECT *
        FROM public.restaurant_branches
        WHERE operational_mode = 'BUSY'
          AND busy_until IS NOT NULL
          AND busy_until <= v_now
        FOR UPDATE SKIP LOCKED
    LOOP
        UPDATE public.restaurant_branches
        SET operational_mode = 'OPEN',
            busy_delay_minutes = 0,
            busy_until = NULL,
            updated_at = v_now
        WHERE id = v_branch.id;

        INSERT INTO public.restaurant_operational_audit_logs (
            restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
            before_state, after_state
        ) VALUES (
            v_branch.restaurant_id,
            v_branch.id,
            'AUTO_EXPIRE_BUSY_MODE',
            NULL,
            'SYSTEM',
            'Busy duration elapsed',
            jsonb_build_object('operational_mode', 'BUSY', 'busy_delay_minutes', v_branch.busy_delay_minutes, 'busy_until', v_branch.busy_until),
            jsonb_build_object('operational_mode', 'OPEN', 'busy_delay_minutes', 0, 'busy_until', NULL)
        );

        v_expired_count := v_expired_count + 1;
        v_expired_ids := array_append(v_expired_ids, v_branch.id::TEXT);
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'expired_count', v_expired_count,
        'expired_branch_ids', v_expired_ids
    );
END;
$$;

-- Source: 20261202000007_daily_performance_earnings_rows_and_chef_soldout.sql:524
CREATE OR REPLACE FUNCTION public.dispatch_daily_owner_summaries(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_rest RECORD;
    v_ops JSONB;
    v_orders_count INTEGER;
    v_missed_count INTEGER;
    v_avg_rating TEXT;
    v_owner RECORD;
    v_token RECORD;
    v_dedupe TEXT;
    v_lang TEXT;
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
    v_rendered_title TEXT;
    v_rendered_body TEXT;
    v_notif_id VARCHAR(80);
    v_restaurants_notified INTEGER := 0;
    v_notifications_created INTEGER := 0;
    v_pushes_queued INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    FOR v_rest IN
        SELECT r.id, r.name
        FROM public.restaurants r
        WHERE r.is_active = TRUE
          AND r.archived_at IS NULL
    LOOP
        v_ops := public._restaurant_daily_operations(v_rest.id, v_date);
        v_orders_count := COALESCE((v_ops->>'orders_count')::INTEGER, 0);

        -- Only send to restaurants with at least 1 order today
        IF v_orders_count < 1 THEN
            CONTINUE;
        END IF;

        v_missed_count := COALESCE((v_ops->>'missed_orders_count')::INTEGER, 0);
        v_avg_rating := v_ops->>'average_rating_today';
        v_dedupe := 'daily_summary:' || v_rest.id || ':' || v_date::TEXT;

        v_title_en := 'Today at ' || v_rest.name;
        v_title_sw := 'Leo katika ' || v_rest.name;

        -- Strictly counts only: NO money figures on lock screens
        v_body_en := 'Today: ' || v_orders_count || ' orders, ' || v_missed_count || ' missed'
            || CASE WHEN v_avg_rating IS NOT NULL THEN ', rating ' || v_avg_rating ELSE '' END
            || '. Open MloHub to see earnings.';
        v_body_sw := 'Leo: oda ' || v_orders_count || ', umekosa ' || v_missed_count
            || CASE WHEN v_avg_rating IS NOT NULL THEN ', tathmini ' || v_avg_rating ELSE '' END
            || '. Fungua MloHub uone mapato.';

        v_restaurants_notified := v_restaurants_notified + 1;

        FOR v_owner IN
            SELECT DISTINCT
                rm.user_id,
                COALESCE(pr.language, 'sw') AS language
            FROM public.restaurant_members rm
            LEFT JOIN public.profiles pr ON pr.id = rm.user_id
            WHERE rm.restaurant_id = v_rest.id
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
              AND COALESCE(rm.status, 'ACTIVE') = 'ACTIVE'
        LOOP
            v_lang := CASE WHEN lower(v_owner.language) = 'en' THEN 'en' ELSE 'sw' END;
            v_rendered_title := CASE WHEN v_lang = 'en' THEN v_title_en ELSE v_title_sw END;
            v_rendered_body  := CASE WHEN v_lang = 'en' THEN v_body_en ELSE v_body_sw END;

            v_notif_id := NULL;
            INSERT INTO public.notifications (
                user_id,
                type,
                category,
                title_en,
                title_sw,
                message_en,
                message_sw,
                restaurant_id,
                action_type,
                data,
                communication_class,
                priority,
                locale,
                dedupe_key
            ) VALUES (
                v_owner.user_id,
                'DAILY_PERFORMANCE_SUMMARY',
                'SYSTEM'::public.notification_category_enum,
                v_title_en,
                v_title_sw,
                v_body_en,
                v_body_sw,
                v_rest.id,
                'OPEN_PORTAL_OVERVIEW',
                jsonb_build_object(
                    'date', v_date,
                    'orders_count', v_orders_count,
                    'missed_orders_count', v_missed_count,
                    'average_rating_today', v_avg_rating
                ),
                'TRANSACTIONAL'::public.communication_class_enum,
                'NORMAL'::public.notification_priority_enum,
                v_lang,
                v_dedupe
            )
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            RETURNING id INTO v_notif_id;

            IF v_notif_id IS NOT NULL THEN
                v_notifications_created := v_notifications_created + 1;

                -- Queue PUSH deliveries ONLY (never SMS)
                FOR v_token IN
                    SELECT id, expo_token
                    FROM public.push_tokens
                    WHERE user_id = v_owner.user_id
                      AND revoked_at IS NULL
                      AND expo_token IS NOT NULL
                      AND trim(expo_token) <> ''
                LOOP
                    INSERT INTO public.notification_deliveries (
                        notification_id,
                        user_id,
                        channel,
                        recipient_address,
                        provider,
                        status,
                        idempotency_key,
                        locale,
                        rendered_title,
                        rendered_body
                    ) VALUES (
                        v_notif_id,
                        v_owner.user_id,
                        'PUSH'::public.notification_channel_enum,
                        v_token.expo_token,
                        'EXPO_PUSH',
                        'PENDING'::public.notification_delivery_status_enum,
                        v_dedupe || ':push:' || v_owner.user_id::TEXT || ':' || v_token.id,
                        v_lang,
                        v_rendered_title,
                        v_rendered_body
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;

                    IF FOUND THEN
                        v_pushes_queued := v_pushes_queued + 1;
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'date', v_date,
        'restaurants_notified', v_restaurants_notified,
        'notifications_created', v_notifications_created,
        'pushes_queued', v_pushes_queued
    );
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql:1525
CREATE OR REPLACE FUNCTION public.run_daily_money_reconciliation_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_existing RECORD;
    v_report JSONB;
    v_status TEXT;
    v_all_balanced BOOLEAN;
    v_total_diff BIGINT;
    v_admin RECORD;
    v_dedupe TEXT;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_notified_count INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for reconciliation cron.';
    END IF;

    -- Idempotency check: if already stored for this Dar es Salaam day, return stored record without re-notifying
    SELECT * INTO v_existing
    FROM public.daily_money_reconciliations
    WHERE reconciliation_date = v_date
    FOR UPDATE;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'reconciliation_date', v_date,
            'status', v_existing.status,
            'all_balanced', v_existing.all_balanced,
            'total_discrepancy_tzs', v_existing.total_discrepancy_tzs,
            'notified_admins', 0
        );
    END IF;

    v_report := public._compute_daily_money_reconciliation(v_date);
    v_status := v_report->>'status';
    v_all_balanced := COALESCE((v_report->>'all_balanced')::BOOLEAN, FALSE);
    v_total_diff := COALESCE((v_report->>'total_discrepancy_tzs')::BIGINT, 0);

    INSERT INTO public.daily_money_reconciliations (
        reconciliation_date, status, all_balanced, total_discrepancy_tzs,
        lines, report, run_count, first_run_at, last_run_at
    ) VALUES (
        v_date, v_status, v_all_balanced, v_total_diff,
        v_report->'lines', v_report, 1, v_now, v_now
    )
    ON CONFLICT (reconciliation_date) DO NOTHING;

    IF NOT v_all_balanced THEN
        v_dedupe := 'daily_money_check:' || v_date::TEXT;
        v_title_en := 'Money check mismatch (' || v_date::TEXT || ')';
        v_title_sw := 'Tofauti ya hesabu za pesa (' || v_date::TEXT || ')';
        v_body_en := 'Daily money reconciliation for ' || v_date::TEXT || ' found TZS ' || v_total_diff::TEXT || ' discrepancy. Open MloHub Admin to review.';
        v_body_sw := 'Uhakiki wa pesa wa ' || v_date::TEXT || ' umegundua tofauti ya TZS ' || v_total_diff::TEXT || '. Fungua MloHub Admin kukagua.';

        PERFORM public.emit_notification_event(
            p_event_type := 'SYSTEM_ANNOUNCEMENT'::public.notification_event_type_enum,
            p_aggregate_type := 'DAILY_RECONCILIATION',
            p_aggregate_id := v_date::TEXT,
            p_payload := jsonb_build_object(
                'reconciliation_date', v_date,
                'total_discrepancy_tzs', v_total_diff,
                'dedupe_key', v_dedupe
            ),
            p_idempotency_key := v_dedupe,
            p_priority := 'HIGH'::public.notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
        );

        FOR v_admin IN
            SELECT p.id, CASE WHEN lower(COALESCE(p.language, 'en')) = 'sw' THEN 'sw' ELSE 'en' END AS lang
            FROM public.profiles p
            WHERE (p.role IN ('ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum)
                   OR p.roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
              AND COALESCE(p.status::TEXT, 'ACTIVE') <> 'SUSPENDED'
        LOOP
            INSERT INTO public.notifications (
                user_id, type, category, title_en, title_sw, message_en, message_sw,
                action_type, data, communication_class, priority, locale, dedupe_key
            ) VALUES (
                v_admin.id, 'SYSTEM_ANNOUNCEMENT', 'SYSTEM'::public.notification_category_enum,
                v_title_en, v_title_sw, v_body_en, v_body_sw,
                'OPEN_ADMIN_PAYMENTS', jsonb_build_object('reconciliation_date', v_date, 'total_discrepancy_tzs', v_total_diff),
                'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
                v_admin.lang, v_dedupe
            )
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            RETURNING id INTO v_notif_id;

            IF v_notif_id IS NOT NULL THEN
                v_notified_count := v_notified_count + 1;
                FOR v_token IN
                    SELECT id, expo_token FROM public.push_tokens
                    WHERE user_id = v_admin.id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
                LOOP
                    INSERT INTO public.notification_deliveries (
                        notification_id, user_id, channel, recipient_address, provider, status,
                        idempotency_key, locale, rendered_title, rendered_body
                    ) VALUES (
                        v_notif_id, v_admin.id, 'PUSH'::public.notification_channel_enum,
                        v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                        v_dedupe || ':push:' || v_token.id, v_admin.lang,
                        CASE WHEN v_admin.lang = 'sw' THEN v_title_sw ELSE v_title_en END,
                        CASE WHEN v_admin.lang = 'sw' THEN v_body_sw ELSE v_body_en END
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;
                END LOOP;
            END IF;
        END LOOP;

        UPDATE public.daily_money_reconciliations
        SET notified_admins_at = v_now
        WHERE reconciliation_date = v_date AND notified_admins_at IS NULL;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent', FALSE,
        'reconciliation_date', v_date,
        'status', v_status,
        'all_balanced', v_all_balanced,
        'total_discrepancy_tzs', v_total_diff,
        'notified_admins', v_notified_count
    );
END;
$$;

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql:264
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
    IF NOT public.is_service_or_scheduler() THEN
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

-- Source: 20261214000011_p4_3_receipts_preferences_and_refund_notifs.sql:304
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
    IF NOT public.is_service_or_scheduler() THEN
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

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql:725
CREATE OR REPLACE FUNCTION public.generate_monthly_commission_invoices_job(
    p_month_start DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_month DATE := COALESCE(
        date_trunc('month', p_month_start)::DATE,
        (date_trunc('month', (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')) - INTERVAL '1 month')::DATE
    );
    v_period_start TIMESTAMPTZ := (v_target_month::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end   TIMESTAMPTZ := ((v_target_month + INTERVAL '1 month')::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_inv_year     INTEGER := EXTRACT(YEAR FROM v_target_month)::INTEGER;
    v_cfg          RECORD;
    v_rest         RECORD;
    v_next_seq     BIGINT;
    v_inv_no       VARCHAR(30);
    v_inv_id       UUID;
    v_lines        JSONB;
    v_online_cnt   INTEGER;
    v_cash_cnt     INTEGER;
    v_online_comm  BIGINT;
    v_cash_comm    BIGINT;
    v_cash_svc     BIGINT;
    v_vatable_online BIGINT;
    v_vatable_cash   BIGINT;
    v_vat_online   BIGINT;
    v_vat_cash     BIGINT;
    v_comm_vat     BIGINT;
    v_vat_active   BOOLEAN;
    v_amount_netted BIGINT;
    v_gross_due    BIGINT;
    v_vat_batch_id UUID;
    v_created      INTEGER := 0;
    v_skipped      INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Monthly invoice generator requires service_role.';
    END IF;

    SELECT
        COALESCE(platform_legal_name, '') AS plat_name,
        COALESCE(platform_address, '') AS plat_addr,
        NULLIF(trim(COALESCE(platform_tin, '')), '') AS plat_tin,
        COALESCE(vat_registered, FALSE) AS vat_registered,
        vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from
    INTO v_cfg
    FROM public.platform_financial_settings LIMIT 1;

    -- Lock invoice year counter up front for gap-free sequencing
    INSERT INTO public.invoice_number_counters (document_type, invoice_year, last_number)
    VALUES ('INVOICE', v_inv_year, 0)
    ON CONFLICT (document_type, invoice_year) DO NOTHING;

    PERFORM 1 FROM public.invoice_number_counters
    WHERE document_type = 'INVOICE' AND invoice_year = v_inv_year
    FOR UPDATE;

    FOR v_rest IN
        SELECT DISTINCT r.id, r.name, r.address, NULLIF(trim(COALESCE(r.tin_number, '')), '') AS tin_number
        FROM public.restaurants r
        JOIN public.orders o ON o.restaurant_id = r.id
        WHERE o.created_at >= v_period_start
          AND o.created_at < v_period_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
        ORDER BY r.id ASC
    LOOP
        IF EXISTS (
            SELECT 1 FROM public.restaurant_commission_invoices
            WHERE restaurant_id = v_rest.id
              AND period_start = v_period_start
              AND period_end = v_period_end
              AND document_type = 'INVOICE'
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        -- Aggregate orders by dining_option & payment mode (online vs cash)
        WITH base_orders AS (
            SELECT
                o.id,
                COALESCE(o.dining_option, 'Takeaway') AS dining_option,
                (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') AS is_cash,
                o.created_at,
                COALESCE(s.platform_commission_tzs, 0)::BIGINT AS commission_tzs,
                COALESCE(s.customer_service_fee_tzs, o.service_fee_tzs, 0)::BIGINT AS service_fee_tzs,
                COALESCE(s.commission_basis_points_snapshot, 0)::INTEGER AS rate_bps
            FROM public.orders o
            LEFT JOIN public.order_financial_snapshots s ON s.order_id = o.id
            WHERE o.restaurant_id = v_rest.id
              AND o.created_at >= v_period_start
              AND o.created_at < v_period_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
        )
        SELECT
            COALESCE(COUNT(*) FILTER (WHERE NOT is_cash), 0)::INTEGER,
            COALESCE(COUNT(*) FILTER (WHERE is_cash), 0)::INTEGER,
            COALESCE(SUM(commission_tzs) FILTER (WHERE NOT is_cash), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE is_cash), 0)::BIGINT,
            COALESCE(SUM(service_fee_tzs) FILTER (WHERE is_cash), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE NOT is_cash AND v_cfg.vat_registered AND v_cfg.vat_effective_from IS NOT NULL AND created_at >= v_cfg.vat_effective_from), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE is_cash AND v_cfg.vat_registered AND v_cfg.vat_effective_from IS NOT NULL AND created_at >= v_cfg.vat_effective_from), 0)::BIGINT
        INTO v_online_cnt, v_cash_cnt, v_online_comm, v_cash_comm, v_cash_svc, v_vatable_online, v_vatable_cash
        FROM base_orders;

        -- Build per-type line items (online lines marked deducted_from_payouts = TRUE)
        WITH grouped AS (
            SELECT
                COALESCE(o.dining_option, 'Takeaway') AS dining_option,
                (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') AS is_cash,
                COALESCE(s.commission_basis_points_snapshot, 0)::INTEGER AS rate_bps,
                COUNT(*)::INTEGER AS order_count,
                COALESCE(SUM(s.platform_commission_tzs), 0)::BIGINT AS commission_tzs,
                COALESCE(SUM(CASE WHEN (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') THEN COALESCE(s.customer_service_fee_tzs, o.service_fee_tzs, 0) ELSE 0 END), 0)::BIGINT AS cash_service_fee_tzs
            FROM public.orders o
            LEFT JOIN public.order_financial_snapshots s ON s.order_id = o.id
            WHERE o.restaurant_id = v_rest.id
              AND o.created_at >= v_period_start
              AND o.created_at < v_period_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
            GROUP BY 1, 2, 3
        )
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'dining_option', dining_option,
                'is_cash', is_cash,
                'rate_bps', rate_bps,
                'order_count', order_count,
                'commission_tzs', commission_tzs,
                'cash_service_fee_tzs', cash_service_fee_tzs,
                'deducted_from_payouts', (NOT is_cash)
            ) ORDER BY is_cash ASC, dining_option ASC, rate_bps ASC
        ), '[]'::jsonb)
        INTO v_lines
        FROM grouped;

        -- VAT ONLY on commission (online + cash); NEVER on cash_service_fee (already taxed on customer receipt!)
        v_vat_active := (
            v_cfg.vat_registered = TRUE
            AND v_cfg.vat_effective_from IS NOT NULL
            AND (v_vatable_online > 0 OR v_vatable_cash > 0)
        );
        v_vat_online := CASE WHEN v_vat_active THEN public._compute_vat_tzs(v_vatable_online, v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive) ELSE 0 END;
        v_vat_cash   := CASE WHEN v_vat_active THEN public._compute_vat_tzs(v_vatable_cash,   v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive) ELSE 0 END;
        v_comm_vat   := v_vat_online + v_vat_cash;

        -- Online commission is already deducted from payouts -> amount_netted; NEVER part of balance_due
        v_amount_netted := v_online_comm + CASE WHEN NOT v_cfg.vat_prices_inclusive THEN v_vat_online ELSE 0 END;
        v_gross_due     := v_cash_comm + v_cash_svc + CASE WHEN NOT v_cfg.vat_prices_inclusive THEN v_vat_cash ELSE 0 END;

        UPDATE public.invoice_number_counters
        SET last_number = last_number + 1
        WHERE document_type = 'INVOICE' AND invoice_year = v_inv_year
        RETURNING last_number INTO v_next_seq;

        v_inv_no := 'INV-' || v_inv_year::TEXT || '-' || LPAD(v_next_seq::TEXT, 6, '0');

        INSERT INTO public.restaurant_commission_invoices (
            document_type, invoice_number, restaurant_id, period_start, period_end,
            platform_name, platform_address, platform_tin,
            vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive,
            restaurant_name, restaurant_address, restaurant_tin,
            line_items, online_order_count, cash_order_count,
            online_commission_tzs, cash_commission_tzs, cash_service_fee_tzs,
            commission_vat_tzs, amount_netted_tzs, gross_receivable_due_tzs,
            amount_paid_tzs, balance_due_tzs,
            status
        ) VALUES (
            'INVOICE', v_inv_no, v_rest.id, v_period_start, v_period_end,
            v_cfg.plat_name, v_cfg.plat_addr, v_cfg.plat_tin,
            v_vat_active, CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
            CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
            v_cfg.vat_prices_inclusive,
            v_rest.name, v_rest.address, v_rest.tin_number,
            v_lines, v_online_cnt, v_cash_cnt,
            v_online_comm, v_cash_comm, v_cash_svc,
            v_comm_vat, v_amount_netted, v_gross_due,
            0, v_gross_due,
            CASE WHEN v_gross_due = 0 THEN 'SETTLED' ELSE 'DUE' END
        ) RETURNING id INTO v_inv_id;

        -- Post balanced VAT_COLLECTED ledger entry for commission VAT
        IF v_comm_vat > 0 THEN
            INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
            VALUES ('COMMISSION_INVOICE_VAT', v_comm_vat, FALSE, 'vat:invoice:' || v_inv_no)
            ON CONFLICT (idempotency_key) DO NOTHING
            RETURNING id INTO v_vat_batch_id;

            IF v_vat_batch_id IS NOT NULL THEN
                INSERT INTO public.financial_ledger_entries (
                    batch_id, entry_type, entity_type, entity_id, restaurant_id,
                    amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
                ) VALUES
                (
                    v_vat_batch_id, 'VAT_COLLECTED', 'INVOICE', v_inv_no, v_rest.id,
                    v_comm_vat, 'DEBIT',
                    CASE WHEN NOT v_cfg.vat_prices_inclusive AND v_vat_cash > 0 AND v_vat_online = 0 THEN 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum ELSE 'PLATFORM_REVENUE'::public.financial_account_type_enum END,
                    'INVOICE', v_inv_no, 'Commission VAT on ' || v_inv_no, 'vat:invoice:' || v_inv_no || ':dr'
                ),
                (
                    v_vat_batch_id, 'VAT_COLLECTED', 'INVOICE', v_inv_no, v_rest.id,
                    v_comm_vat, 'CREDIT', 'VAT_PAYABLE',
                    'INVOICE', v_inv_no, 'VAT payable on commission invoice ' || v_inv_no, 'vat:invoice:' || v_inv_no || ':cr'
                );
                PERFORM public.close_and_verify_posting_batch(v_vat_batch_id);
            END IF;
        END IF;

        -- Allocate any existing receivable payments / V2 nettings immediately
        PERFORM public.apply_receivable_payments_to_invoices(v_rest.id);

        -- Enqueue fiscal receipt asynchronously (never blocks invoicing)
        BEGIN
            IF (v_online_comm + v_cash_comm) > 0 THEN
                PERFORM public._enqueue_fiscal_receipt_internal(
                    'COMMISSION_INVOICE', v_inv_no, v_rest.id, (v_online_comm + v_cash_comm), v_comm_vat
                );
            END IF;
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;

        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'period_start', v_period_start,
        'period_end', v_period_end,
        'created', v_created,
        'skipped', v_skipped
    );
END;
$$;

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql:821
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
            WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
              AND fle.direction = 'DEBIT'
        ), 0)::BIGINT,
        COALESCE(SUM(
            CASE
                WHEN fle.entry_type NOT IN (
                    'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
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

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql:1099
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
    IF NOT public.is_service_or_scheduler() THEN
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

-- Only run_settlements_v2_job calls this; no admin screen does.
REVOKE ALL ON FUNCTION public.calculate_merchant_settlement_v2(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calculate_merchant_settlement_v2(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, DATE) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Internal helpers (called by confirm_cash_received_secure,
--    admin_resolve_cash_mismatch_secure, approve_restaurant_adjustment_secure,
--    compute_opening_balances_secure and finalize_payment_capture_rpc)
-- ----------------------------------------------------------------------------
-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql:140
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
    -- Protected by revoked EXECUTE, not by a role test (see file header).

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
        ELSE 'ADJUSTMENT'::public.financial_account_type_enum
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

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql:302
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
    -- Protected by revoked EXECUTE, not by a role test (see file header).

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

    -- VAT applies ONLY to customer service_fee_tzs on documents on/after vat_effective_from (taxed ONCE here, never on restaurant invoice)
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
        items_snapshot, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
        currency, payment_method, masked_payer_phone, provider_reference,
        is_tax_invoice, vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive, service_fee_vat_tzs
    ) VALUES (
        v_receipt_no, v_year,
        p_payment_id, v_target_order_id, v_res_id, v_cm_id,
        v_customer_id, v_restaurant_id,
        COALESCE(v_rest.name, 'Restaurant'), v_rest.tin_number,
        COALESCE(v_cfg.plat_name, 'MloHub'), v_cfg.plat_tin,
        v_items, v_subtotal, v_delivery, v_service, v_total,
        'TZS', v_method, public._mask_phone_for_receipt(v_phone), v_prov_ref,
        v_vat_active, v_vat_active,
        CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
        CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
        COALESCE(v_cfg.vat_prices_inclusive, TRUE),
        v_service_vat
    );

    -- Post balanced VAT_COLLECTED ledger movement for service fee VAT (when > 0)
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

    -- Enqueue fiscal receipt asynchronously (never blocks receipt issuance!)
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

REVOKE ALL ON FUNCTION public.post_restaurant_ledger_movement_internal(VARCHAR, public.financial_entry_type_enum, public.financial_account_type_enum, public.financial_direction_enum, BIGINT, VARCHAR, TEXT, VARCHAR, VARCHAR, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._issue_payment_receipt_internal(VARCHAR, VARCHAR) FROM PUBLIC, anon, authenticated;
