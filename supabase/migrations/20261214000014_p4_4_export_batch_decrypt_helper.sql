-- ============================================================================
-- P4-4: Service-role-only helper for server-side Manual Payout Batch CSV Export
-- Decrypts merchant_payout_destination_secrets in Postgres Vault ONLY when
-- called by the authenticated admin+AAL2 Edge Function export-payout-batch-csv.
-- Never callable by anon or authenticated directly.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._export_manual_payout_batch_rows_internal(
    p_batch_id UUID,
    p_admin_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_batch RECORD;
    v_key TEXT;
    v_rows JSONB;
BEGIN
    IF p_admin_id IS NULL OR NOT public.is_admin(p_admin_id) THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required for CSV payout export.';
    END IF;

    SELECT * INTO v_batch
    FROM public.manual_payout_batches
    WHERE id = p_batch_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Manual payout batch % not found.', p_batch_id;
    END IF;

    IF v_batch.status NOT IN ('APPROVED', 'EXPORTED', 'PARTIALLY_CONFIRMED') THEN
        RAISE EXCEPTION '409 Conflict: Batch must be APPROVED before exporting CSV (current: %).', v_batch.status;
    END IF;

    SELECT decrypted_secret INTO v_key
    FROM vault.decrypted_secrets
    WHERE name = 'mlohub_payout_encryption_key'
    LIMIT 1;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'item_id', i.id,
            'item_type', i.item_type,
            'batch_code', v_batch.batch_code,
            'recipient_name', i.recipient_name,
            'provider', i.provider,
            'amount_tzs', i.amount_tzs,
            'currency', 'TZS',
            'account_number', CASE
                WHEN i.item_type = 'MERCHANT_PAYOUT' AND s.encrypted_account_reference LIKE 'pgp:v1:%' AND v_key IS NOT NULL THEN
                    extensions.pgp_sym_decrypt(
                        decode(substr(s.encrypted_account_reference, length('pgp:v1:') + 1), 'base64'),
                        v_key
                    )
                WHEN i.item_type = 'CUSTOMER_REFUND' THEN
                    COALESCE(r.alternate_phone, p.phone_number, i.masked_destination)
                ELSE
                    i.masked_destination
            END,
            'masked_destination', i.masked_destination,
            'reference', v_batch.batch_code || '-' || left(replace(i.id::TEXT, '-', ''), 8)
        ) ORDER BY i.created_at ASC
    ), '[]'::jsonb)
    INTO v_rows
    FROM public.manual_payout_batch_items i
    LEFT JOIN public.merchant_payout_destination_secrets s ON s.destination_id = i.destination_id
    LEFT JOIN public.refund_requests r ON r.id = i.refund_request_id
    LEFT JOIN public.payments p ON p.id = r.payment_id
    WHERE i.batch_id = p_batch_id
      AND i.status IN ('QUEUED', 'REFERENCE_RECORDED');

    UPDATE public.manual_payout_batches
    SET status = CASE WHEN status = 'APPROVED' THEN 'EXPORTED' ELSE status END,
        exported_by = p_admin_id,
        exported_at = clock_timestamp()
    WHERE id = p_batch_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        p_admin_id::TEXT,
        'EXPORT_MANUAL_PAYOUT_BATCH_CSV',
        'MANUAL_PAYOUT_BATCH',
        p_batch_id::TEXT,
        jsonb_build_object(
            'batch_code', v_batch.batch_code,
            'row_count', jsonb_array_length(v_rows),
            'total_amount_tzs', v_batch.total_amount_tzs
        )
    );

    RETURN jsonb_build_object(
        'batch_code', v_batch.batch_code,
        'total_amount_tzs', v_batch.total_amount_tzs,
        'rows', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public._export_manual_payout_batch_rows_internal(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._export_manual_payout_batch_rows_internal(UUID, UUID) TO service_role;
