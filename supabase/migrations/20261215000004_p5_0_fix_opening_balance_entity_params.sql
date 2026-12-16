-- ============================================================================
-- P5-0: Fix post_restaurant_ledger_movement_internal named parameter names
--       in compute_opening_balances_secure (recreated from 20261215000003).
--       p_reference_type / p_reference_id -> p_entity_type / p_entity_id.
-- ============================================================================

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
    PERFORM public.require_finance_admin_aal2();

    IF NOT COALESCE(p_dry_run, TRUE) THEN
        IF p_restaurant_ids IS NULL OR COALESCE(array_length(p_restaurant_ids, 1), 0) = 0 THEN
            RAISE EXCEPTION '400 OPENING_BALANCE_IDS_REQUIRED: p_restaurant_ids is required when applying opening balances (apply-all is forbidden).';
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

        SELECT COALESCE(SUM(ms.net_payable_tzs), 0)::BIGINT
        INTO v_paid_settlements
        FROM public.merchant_settlements ms
        WHERE ms.restaurant_id = v_rest.id
          AND ms.status = 'PAID'::public.merchant_settlement_status_enum;

        v_expected := v_expected_sales - v_refunds_sent - v_paid_settlements;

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
                RAISE EXCEPTION '409 OPENING_BALANCE_NEEDS_REVIEW: Restaurant % has % order(s) needing review; resolve before applying opening balance.',
                    v_rest.id, v_needs_review_count;
            END IF;

            IF v_gap <> 0 AND NOT v_already_applied THEN
                v_batch_id := public.post_restaurant_ledger_movement_internal(
                    p_restaurant_id => v_rest.id,
                    p_entry_type => 'OPENING_BALANCE'::public.financial_entry_type_enum,
                    p_account_type => CASE WHEN v_gap > 0
                        THEN 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
                        ELSE 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
                    END,
                    p_direction => CASE WHEN v_gap > 0
                        THEN 'CREDIT'::public.financial_direction_enum
                        ELSE 'DEBIT'::public.financial_direction_enum
                    END,
                    p_amount_tzs => ABS(v_gap),
                    p_idempotency_key => 'opening_balance:' || v_rest.id,
                    p_description => 'Opening balance reconciliation (' || v_reason || ')',
                    p_entity_type => 'OPENING_BALANCE',
                    p_entity_id => v_rest.id,
                    p_metadata => jsonb_build_object(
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
