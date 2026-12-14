-- Migration: 20261214000005_p4_1_safe_opening_balances.sql
-- Purpose: Harden compute_opening_balances_secure (recreated from 20261214000004):
--   1. Add platform_financial_settings.environment_name ('production' default | 'staging' | 'local')
--      so sandbox payments are only counted when environment_name <> 'production'.
--   2. Count ONLY orders with a verified captured payment (payments.status = 'SUCCESS',
--      webhook_verified = TRUE, provider in selcom/clickpesa or sandbox in non-prod)
--      AND an order_financial_snapshots row (never fall back to orders.subtotal_tzs).
--   3. Flag orders with payment_status = 'SUCCESS' without a verified payment OR with a
--      verified payment missing a snapshot as needs_review_orders (max 20 ids) / NEEDS_REVIEW.
--   4. Subtract refunds only when actually sent (provider_refund_reference or sent/confirmed timestamp)
--      with responsibility = 'RESTAURANT'.
--   5. Apply requires explicit p_restaurant_ids (no apply-all), admin + AAL2, and refuses
--      any restaurant with needs_review_orders > 0.

ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS environment_name TEXT NOT NULL DEFAULT 'production'
        CHECK (environment_name IN ('local', 'staging', 'production'));

-- Drop old 1-argument signature to avoid overload ambiguity
DROP FUNCTION IF EXISTS public.compute_opening_balances_secure(BOOLEAN);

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
           AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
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

REVOKE ALL ON FUNCTION public.compute_opening_balances_secure(BOOLEAN, VARCHAR[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_opening_balances_secure(BOOLEAN, VARCHAR[]) TO authenticated, service_role;
