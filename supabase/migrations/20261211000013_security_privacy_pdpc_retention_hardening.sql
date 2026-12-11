-- ============================================================================
-- MIGRATION: 20261211000013_security_privacy_pdpc_retention_hardening.sql
-- Prompt 39: Security & Privacy Pass (Tanzania PDPA 2022 / PDPC Readiness)
--   1. Supabase Security Advisor zero-error fixes (security_invoker view,
--      fixed search_path on all user functions, tighten legacy storage policies,
--      private payout-proofs bucket)
--   2. Server-side abuse rate limits (orders, reviews, restaurant sign-ups)
--   3. Privacy consent version tracking, JSON data export ('Download my data'),
--      and account anonymisation ('Delete my account' keeping legal money records)
--   4. Masked customer phones in admin list views + nightly data retention cron
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SECURITY ADVISOR FIXES: SECURITY INVOKER VIEW + FIXED SEARCH_PATH
-- ----------------------------------------------------------------------------
ALTER VIEW public.branch_menu_item_overrides SET (security_invoker = true);

-- Set explicit search_path = public, pg_temp on every non-extension user function in public
DO $$
DECLARE
    v_fn RECORD;
BEGIN
    FOR v_fn IN
        SELECT
            p.oid,
            n.nspname,
            p.proname,
            pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prokind = 'f'
          AND NOT EXISTS (
              SELECT 1 FROM pg_depend d
              WHERE d.objid = p.oid AND d.deptype = 'e'
          )
          AND NOT EXISTS (
              SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}'::text[])) cfg
              WHERE cfg LIKE 'search_path=%'
          )
    LOOP
        EXECUTE format(
            'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp',
            v_fn.nspname,
            v_fn.proname,
            v_fn.args
        );
    END LOOP;
END $$;

-- Prevent authenticated/anon callers from invoking internal/service-only SECURITY DEFINER functions
DO $$
DECLARE
    v_fn RECORD;
BEGIN
    -- 1. Strictly service_role-only internal / webhook / ledger / worker RPCs
    FOR v_fn IN
        SELECT p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f'
          AND p.proname IN (
              'consume_rate_limit',
              'process_payment_webhook_secure',
              'finalize_merchant_payout_rpc',
              'finalize_payment_capture_rpc',
              'finalize_refund_provider_result',
              'claim_outbox_events_secure',
              'claim_pending_deliveries_secure',
              'record_delivery_attempt_secure',
              'record_suppression_secure',
              'close_and_verify_posting_batch',
              'release_reservation_deposit_financially',
              'encrypt_merchant_payout_reference',
              'convert_custom_meal_to_order',
              'get_function_def',
              'emit_notification_event',
              'resolve_event_recipients',
              'match_and_invite_restaurants',
              'refresh_dish_rating_aggregate',
              'refresh_restaurant_rating_aggregate',
              '_compute_daily_money_reconciliation',
              '_compute_restaurant_growth_tasks_internal',
              '_create_approved_refund_request',
              '_enqueue_application_decision_notification',
              '_enqueue_owner_growth_push',
              '_restaurant_daily_operations'
          )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon, authenticated', v_fn.nspname, v_fn.proname, v_fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO service_role', v_fn.nspname, v_fn.proname, v_fn.args);
    END LOOP;

    -- 2. Authenticated-only mutation RPCs: revoke anon/PUBLIC execute
    FOR v_fn IN
        SELECT p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f'
          AND p.proname IN (
              'bulk_set_items_availability_secure',
              'publish_restaurant',
              'replace_menu_item_modifiers_secure',
              'deactivate_push_device_token_secure'
          )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon', v_fn.nspname, v_fn.proname, v_fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated, service_role', v_fn.nspname, v_fn.proname, v_fn.args);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 2. STORAGE HARDENING: DROP OVERLY PERMISSIVE UPLOAD POLICIES + PRIVATE PAYOUT PROOFS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated Upload menu-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Upload restaurant-images" ON storage.objects;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'payout-proofs',
    'payout-proofs',
    FALSE,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

DROP POLICY IF EXISTS "Admins manage payout proofs" ON storage.objects;
CREATE POLICY "Admins manage payout proofs"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'payout-proofs' AND public.is_admin((SELECT auth.uid())))
    WITH CHECK (bucket_id = 'payout-proofs' AND public.is_admin((SELECT auth.uid())));

-- ----------------------------------------------------------------------------
-- 3. SERVER-SIDE ABUSE RATE LIMIT TRIGGERS (Orders, Reviews, Sign-ups)
--    Skipped for service_role / postgres seeds; strictly enforced for auth.uid().
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_enforce_abuse_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_role TEXT := COALESCE(auth.role(), '');
    v_action VARCHAR(64) := TG_ARGV[0];
    v_max_hits INTEGER := TG_ARGV[1]::INTEGER;
    v_window_seconds INTEGER := TG_ARGV[2]::INTEGER;
    v_res JSONB;
BEGIN
    IF v_role = 'service_role' OR v_actor IS NULL THEN
        RETURN NEW;
    END IF;
    IF current_setting('app.load_test_bypass', TRUE) = '1' THEN
        RETURN NEW;
    END IF;

    v_res := public.consume_rate_limit(
        'user:' || v_actor::TEXT || ':' || lower(v_action),
        v_action,
        v_max_hits,
        v_window_seconds,
        NULL,
        v_actor::TEXT
    );

    IF COALESCE((v_res->>'allowed')::BOOLEAN, TRUE) = FALSE THEN
        RAISE EXCEPTION '429 Too Many Requests: Rate limit exceeded for %. Please try again in % seconds.',
            v_action, COALESCE(v_res->>'retry_after_seconds', '60');
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_enforce_abuse_rate_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rate_limit_orders_insert ON public.orders;
CREATE TRIGGER trg_rate_limit_orders_insert
    BEFORE INSERT ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_enforce_abuse_rate_limit('CREATE_ORDER', '60', '3600');

DROP TRIGGER IF EXISTS trg_rate_limit_reviews_insert ON public.reviews;
CREATE TRIGGER trg_rate_limit_reviews_insert
    BEFORE INSERT ON public.reviews
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_enforce_abuse_rate_limit('POST_REVIEW', '15', '3600');

DROP TRIGGER IF EXISTS trg_rate_limit_applications_insert ON public.restaurant_applications;
CREATE TRIGGER trg_rate_limit_applications_insert
    BEFORE INSERT ON public.restaurant_applications
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_enforce_abuse_rate_limit('RESTAURANT_SIGNUP', '5', '3600');

-- ----------------------------------------------------------------------------
-- 4. PDPA 2022 / PDPC PRIVACY CONSENT, JSON EXPORT & ACCOUNT ANONYMISATION
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ALTER COLUMN phone DROP NOT NULL;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS privacy_policy_version VARCHAR(32),
    ADD COLUMN IF NOT EXISTS privacy_accepted_at    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS terms_version          VARCHAR(32),
    ADD COLUMN IF NOT EXISTS anonymized_at          TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.record_privacy_consent_secure(
    p_privacy_version TEXT DEFAULT '2026-12-draft-v1',
    p_terms_version   TEXT DEFAULT '2026-12-draft-v1'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required.';
    END IF;

    UPDATE public.profiles
    SET privacy_policy_version = left(trim(COALESCE(p_privacy_version, '2026-12-draft-v1')), 32),
        terms_version = left(trim(COALESCE(p_terms_version, '2026-12-draft-v1')), 32),
        privacy_accepted_at = v_now,
        updated_at = v_now
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'success', TRUE,
        'privacy_policy_version', left(trim(COALESCE(p_privacy_version, '2026-12-draft-v1')), 32),
        'terms_version', left(trim(COALESCE(p_terms_version, '2026-12-draft-v1')), 32),
        'accepted_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_privacy_consent_secure(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_privacy_consent_secure(TEXT, TEXT) TO authenticated, service_role;

-- 'Download my data': JSON export strictly for the authenticated caller's own records
CREATE OR REPLACE FUNCTION public.export_my_personal_data_secure()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_profile JSONB;
    v_addresses JSONB;
    v_orders JSONB;
    v_payments JSONB;
    v_reviews JSONB;
    v_tickets JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required to download your data.';
    END IF;

    SELECT jsonb_build_object(
        'id', id,
        'full_name', full_name,
        'email', email,
        'phone', phone,
        'location', location,
        'language', language,
        'role', role,
        'privacy_policy_version', privacy_policy_version,
        'terms_version', terms_version,
        'privacy_accepted_at', privacy_accepted_at,
        'created_at', created_at
    )
    INTO v_profile
    FROM public.profiles
    WHERE id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'label', label, 'street_address', street_address, 'area_name', area_name, 'created_at', created_at
    )), '[]'::jsonb)
    INTO v_addresses
    FROM public.customer_saved_addresses
    WHERE customer_id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'restaurant_id', o.restaurant_id,
        'status', o.status::TEXT,
        'payment_status', o.payment_status::TEXT,
        'dining_option', o.dining_option,
        'subtotal_tzs', o.subtotal_tzs,
        'service_fee_tzs', o.service_fee_tzs,
        'delivery_fee_tzs', o.delivery_fee_tzs,
        'total_tzs', o.total_tzs,
        'delivery_address', o.delivery_address,
        'created_at', o.created_at
    ) ORDER BY o.created_at DESC), '[]'::jsonb)
    INTO v_orders
    FROM public.orders o
    WHERE o.user_id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id,
        'order_id', p.order_id,
        'amount_tzs', p.amount_tzs,
        'method_code', p.method_code,
        'status', p.status::TEXT,
        'merchant_reference', p.merchant_reference,
        'created_at', p.created_at
    ) ORDER BY p.created_at DESC), '[]'::jsonb)
    INTO v_payments
    FROM public.payments p
    WHERE p.user_id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', r.id, 'restaurant_id', r.restaurant_id, 'rating', r.rating,
        'title', r.title, 'comment', r.comment, 'created_at', r.created_at
    ) ORDER BY r.created_at DESC), '[]'::jsonb)
    INTO v_reviews
    FROM public.reviews r
    WHERE r.user_id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'subject', t.subject, 'message', t.message, 'status', t.status, 'created_at', t.created_at
    ) ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_tickets
    FROM public.support_tickets t
    WHERE t.user_id = v_uid;

    RETURN jsonb_build_object(
        'exported_at', clock_timestamp(),
        'data_controller', 'MloHub Tanzania',
        'profile', COALESCE(v_profile, '{}'::jsonb),
        'saved_addresses', v_addresses,
        'orders', v_orders,
        'payments', v_payments,
        'reviews', v_reviews,
        'support_tickets', v_tickets
    );
END;
$$;

REVOKE ALL ON FUNCTION public.export_my_personal_data_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_my_personal_data_secure() TO authenticated, service_role;

-- Allow postgres / service_role / controlled self-service account deletion to update profiles.status
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND NOT public.is_admin(auth.uid())
       AND COALESCE(current_setting('app.privacy_anonymize_bypass', TRUE), '') <> '1' THEN
        IF NEW.role IS DISTINCT FROM OLD.role THEN
            RAISE EXCEPTION '403 Forbidden: You cannot modify your platform role.';
        END IF;
        IF NEW.roles IS DISTINCT FROM OLD.roles THEN
            RAISE EXCEPTION '403 Forbidden: You cannot modify your role list.';
        END IF;
        IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
            RAISE EXCEPTION '403 Forbidden: You cannot modify your account type.';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION '403 Forbidden: You cannot modify your account status.';
        END IF;
        IF NEW.is_phone_verified IS DISTINCT FROM OLD.is_phone_verified THEN
            RAISE EXCEPTION '403 Forbidden: Phone verification status must be updated via server.';
        END IF;
        IF NEW.is_email_verified IS DISTINCT FROM OLD.is_email_verified THEN
            RAISE EXCEPTION '403 Forbidden: Email verification status must be updated via server.';
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- 'Delete my account': anonymise personal fields while retaining legal order/payment/ledger records
CREATE OR REPLACE FUNCTION public.delete_my_account_secure(
    p_confirmation TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_old_phone TEXT;
    v_anon_email TEXT;
    v_orders_kept INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required to delete your account.';
    END IF;
    IF upper(trim(COALESCE(p_confirmation, ''))) <> 'DELETE' THEN
        RAISE EXCEPTION '400 Bad Request: Type DELETE to confirm account deletion.';
    END IF;

    SELECT phone INTO v_old_phone FROM public.profiles WHERE id = v_uid;
    v_anon_email := 'deleted_' || substr(replace(v_uid::TEXT, '-', ''), 1, 12) || '@anonymized.mlohub.local';

    PERFORM set_config('app.privacy_anonymize_bypass', '1', TRUE);

    -- 1. Anonymise profile PII and deactivate account
    UPDATE public.profiles
    SET full_name = 'Deleted User',
        email = v_anon_email,
        phone = NULL,
        location = NULL,
        delivery_address = NULL,
        neighborhood = NULL,
        company_or_group = NULL,
        avatar_url = NULL,
        status = 'DELETED',
        anonymized_at = v_now,
        updated_at = v_now
    WHERE id = v_uid;

    -- 2. Remove disposable personal records (addresses, push subscriptions, favorites, OTPs)
    DELETE FROM public.customer_saved_addresses WHERE customer_id = v_uid;
    DELETE FROM public.web_push_subscriptions WHERE user_id = v_uid;
    DELETE FROM public.push_device_tokens WHERE user_id = v_uid;
    DELETE FROM public.customer_favorite_restaurants WHERE customer_id = v_uid;
    IF v_old_phone IS NOT NULL AND to_regclass('public.otp_verifications') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.otp_verifications WHERE phone = $1' USING v_old_phone;
    END IF;

    -- 3. Scrub personal fields on orders & payments while keeping accounting/tax amounts & order_items
    UPDATE public.orders
    SET delivery_address = CASE WHEN delivery_address IS NOT NULL THEN '[anonymized]' ELSE NULL END,
        special_instructions = NULL,
        customer_phone = NULL,
        updated_at = v_now
    WHERE user_id = v_uid;

    GET DIAGNOSTICS v_orders_kept = ROW_COUNT;

    UPDATE public.payments
    SET phone_number = 'REDACTED',
        updated_at = v_now
    WHERE user_id = v_uid;

    UPDATE public.support_tickets
    SET contact_info = NULL
    WHERE user_id = v_uid;

    -- 4. Immutable audit entry (no PII)
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_uid::TEXT,
        'Self-Service User',
        'ACCOUNT_ANONYMIZED',
        'USER_ACCOUNT',
        v_uid::TEXT,
        jsonb_build_object('orders_retained_anonymized', v_orders_kept, 'anonymized_at', v_now),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'anonymized_at', v_now,
        'orders_retained', v_orders_kept
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account_secure(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account_secure(TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. PHONE MASKING HELPER & MASKED PHONES IN ADMIN ORDER LISTS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mask_phone_number(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_digits TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
BEGIN
    IF length(v_digits) < 6 THEN
        RETURN NULL;
    END IF;
    RETURN '+' || left(v_digits, 4) || ' ••• ' || right(v_digits, 3);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_orders(
    p_filter JSONB DEFAULT '{}'::jsonb,
    p_cursor TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_search TEXT := lower(trim(COALESCE(p_filter->>'search', '')));
    v_status TEXT := upper(trim(COALESCE(p_filter->>'status', '')));
    v_pay_status TEXT := upper(trim(COALESCE(p_filter->>'payment_status', '')));
    v_limit INTEGER := GREATEST(1, LEAST(50, COALESCE((p_filter->>'limit')::INTEGER, 25)));
    v_rows JSONB;
    v_next_cursor TIMESTAMPTZ := NULL;
    v_has_more BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    WITH matched AS (
        SELECT
            o.id,
            o.order_number,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            public.mask_phone_number(COALESCE(NULLIF(trim(o.customer_phone), ''), p.phone)) AS customer_phone_masked,
            o.status::TEXT AS status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.subtotal_tzs,
            o.delivery_fee_tzs,
            o.service_fee_tzs,
            o.total_tzs,
            o.cancellation_source,
            o.cancellation_reason,
            o.accept_by_at,
            o.estimated_ready_at,
            o.created_at,
            o.updated_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        LEFT JOIN public.profiles p ON p.id = o.user_id
        WHERE (p_cursor IS NULL OR o.created_at < p_cursor)
          AND (v_status = '' OR v_status = 'ALL' OR o.status::TEXT = v_status)
          AND (v_pay_status = '' OR v_pay_status = 'ALL' OR o.payment_status::TEXT = v_pay_status)
          AND (
              v_search = ''
              OR lower(COALESCE(o.order_number, '')) LIKE '%' || v_search || '%'
              OR lower(o.id) LIKE '%' || v_search || '%'
              OR lower(COALESCE(r.name, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(o.customer_phone, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(p.phone, '')) LIKE '%' || v_search || '%'
              OR (
                  length(regexp_replace(v_search, '\D', '', 'g')) >= 7
                  AND (
                      regexp_replace(COALESCE(o.customer_phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                      OR regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                  )
              )
          )
        ORDER BY o.created_at DESC
        LIMIT v_limit + 1
    ),
    page AS (
        SELECT * FROM matched LIMIT v_limit
    )
    SELECT
        COALESCE(jsonb_agg(to_jsonb(pg) ORDER BY pg.created_at DESC), '[]'::jsonb),
        (SELECT COUNT(*) > v_limit FROM matched),
        (SELECT MIN(pg2.created_at) FROM page pg2)
    INTO v_rows, v_has_more, v_next_cursor
    FROM page pg;

    RETURN jsonb_build_object(
        'orders', v_rows,
        'has_more', COALESCE(v_has_more, FALSE),
        'next_cursor', CASE WHEN COALESCE(v_has_more, FALSE) THEN v_next_cursor ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_orders(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_orders(JSONB, TIMESTAMPTZ) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. NIGHTLY DATA RETENTION CLEANUP JOB (02:30 EAT / 23:30 UTC)
--    Purges expired OTP codes (>7d), client error events (>30d),
--    stale web push subscriptions (>180d), and old rate limit windows (>24h).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_data_retention_cleanup()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_otps_deleted INTEGER := 0;
    v_errors_deleted INTEGER := 0;
    v_push_deleted INTEGER := 0;
    v_rl_deleted INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    IF to_regclass('public.otp_verifications') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.otp_verifications WHERE created_at < ($1 - INTERVAL ''7 days'')' USING v_now;
        GET DIAGNOSTICS v_otps_deleted = ROW_COUNT;
    END IF;

    DELETE FROM public.client_error_events
    WHERE created_at < (v_now - INTERVAL '30 days');
    GET DIAGNOSTICS v_errors_deleted = ROW_COUNT;

    DELETE FROM public.web_push_subscriptions
    WHERE updated_at < (v_now - INTERVAL '180 days');
    GET DIAGNOSTICS v_push_deleted = ROW_COUNT;

    IF to_regclass('public.api_rate_limits') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.api_rate_limits WHERE window_end < ($1 - INTERVAL ''24 hours'')' USING v_now;
        GET DIAGNOSTICS v_rl_deleted = ROW_COUNT;
    END IF;

    INSERT INTO public.system_worker_heartbeats (worker_name, status, last_heartbeat, details)
    VALUES (
        'mlohub_nightly_data_retention',
        'HEALTHY',
        v_now,
        jsonb_build_object(
            'otps_deleted', v_otps_deleted,
            'client_errors_deleted', v_errors_deleted,
            'stale_web_push_deleted', v_push_deleted,
            'rate_limits_deleted', v_rl_deleted
        )
    )
    ON CONFLICT (worker_name) DO UPDATE
    SET status = 'HEALTHY',
        last_heartbeat = EXCLUDED.last_heartbeat,
        details = EXCLUDED.details;

    RETURN jsonb_build_object(
        'success', TRUE,
        'ran_at', v_now,
        'otps_deleted', v_otps_deleted,
        'client_errors_deleted', v_errors_deleted,
        'stale_web_push_deleted', v_push_deleted,
        'rate_limits_deleted', v_rl_deleted
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_data_retention_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_data_retention_cleanup() TO service_role;

DO $$
BEGIN
    IF to_regclass('cron.job') IS NOT NULL THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'mlohub_nightly_data_retention';

        PERFORM cron.schedule(
            'mlohub_nightly_data_retention',
            '30 23 * * *',
            $cron$SELECT public.run_data_retention_cleanup();$cron$
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Skipping pg_cron scheduling for mlohub_nightly_data_retention: %', SQLERRM;
END $$;

COMMIT;
