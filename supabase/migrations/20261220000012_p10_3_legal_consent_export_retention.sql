-- ============================================================================
-- P10-3: Legal Documents, Acceptances, Data Export, PDPC Retention & Cleanup
-- ============================================================================

-- 1. Legal documents & acceptances
CREATE TABLE IF NOT EXISTS public.legal_documents (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind         VARCHAR(40) NOT NULL CHECK (kind IN ('CUSTOMER_TERMS', 'PRIVACY_POLICY', 'MERCHANT_AGREEMENT')),
    version      VARCHAR(40) NOT NULL,
    language     VARCHAR(10) NOT NULL CHECK (language IN ('en', 'sw')),
    body_hash    TEXT NOT NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (kind, version, language)
);

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read legal_documents" ON public.legal_documents;
CREATE POLICY "Public read legal_documents"
    ON public.legal_documents FOR SELECT TO anon, authenticated
    USING (TRUE);

CREATE TABLE IF NOT EXISTS public.legal_acceptances (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    restaurant_id VARCHAR(80) NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    document_id   UUID NOT NULL REFERENCES public.legal_documents(id) ON DELETE RESTRICT,
    accepted_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ip_hash       TEXT NULL,
    app_version   VARCHAR(40) NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_acceptances_user_doc_null_rest
    ON public.legal_acceptances(user_id, document_id)
    WHERE restaurant_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_acceptances_user_doc_rest
    ON public.legal_acceptances(user_id, document_id, restaurant_id)
    WHERE restaurant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_user ON public.legal_acceptances(user_id, accepted_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_rest ON public.legal_acceptances(restaurant_id, accepted_at DESC);

ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own legal_acceptances" ON public.legal_acceptances;
CREATE POLICY "Users read own legal_acceptances"
    ON public.legal_acceptances FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Seed initial published versions (en + sw)
INSERT INTO public.legal_documents (kind, version, language, body_hash, published_at)
VALUES
    ('CUSTOMER_TERMS',     '2026-12-v1', 'en', encode(extensions.digest('CUSTOMER_TERMS:2026-12-v1:en', 'sha256'), 'hex'), clock_timestamp()),
    ('CUSTOMER_TERMS',     '2026-12-v1', 'sw', encode(extensions.digest('CUSTOMER_TERMS:2026-12-v1:sw', 'sha256'), 'hex'), clock_timestamp()),
    ('PRIVACY_POLICY',     '2026-12-v1', 'en', encode(extensions.digest('PRIVACY_POLICY:2026-12-v1:en', 'sha256'), 'hex'), clock_timestamp()),
    ('PRIVACY_POLICY',     '2026-12-v1', 'sw', encode(extensions.digest('PRIVACY_POLICY:2026-12-v1:sw', 'sha256'), 'hex'), clock_timestamp()),
    ('MERCHANT_AGREEMENT', '2026-12-v1', 'en', encode(extensions.digest('MERCHANT_AGREEMENT:2026-12-v1:en:8pct-delivery-5pct-takeaway', 'sha256'), 'hex'), clock_timestamp()),
    ('MERCHANT_AGREEMENT', '2026-12-v1', 'sw', encode(extensions.digest('MERCHANT_AGREEMENT:2026-12-v1:sw:8pct-delivery-5pct-takeaway', 'sha256'), 'hex'), clock_timestamp())
ON CONFLICT (kind, version, language) DO NOTHING;

-- 2. accept_legal_document_secure & get_legal_acceptance_status_secure
CREATE OR REPLACE FUNCTION public.accept_legal_document_secure(
    p_kind        VARCHAR(40),
    p_version     VARCHAR(40),
    p_language    VARCHAR(10) DEFAULT 'en',
    p_restaurant_id VARCHAR(80) DEFAULT NULL,
    p_app_version VARCHAR(40) DEFAULT NULL,
    p_ip_hash     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_doc RECORD;
    v_acc_id UUID;
    v_lang VARCHAR(10) := CASE WHEN p_language = 'sw' THEN 'sw' ELSE 'en' END;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_restaurant_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.restaurants r
            WHERE r.id = p_restaurant_id AND r.owner_id = v_uid
        ) AND NOT EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.user_id = v_uid AND rm.role = 'OWNER' AND rm.is_active = TRUE
        ) AND NOT public.is_admin(v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Only the restaurant owner can accept the merchant agreement.';
        END IF;
    END IF;

    SELECT * INTO v_doc
    FROM public.legal_documents
    WHERE kind = p_kind AND version = p_version AND language = v_lang
    LIMIT 1;

    IF NOT FOUND THEN
        SELECT * INTO v_doc
        FROM public.legal_documents
        WHERE kind = p_kind AND version = p_version
        LIMIT 1;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Legal document % version % does not exist.', p_kind, p_version;
    END IF;

    IF p_restaurant_id IS NULL THEN
        SELECT id INTO v_acc_id
        FROM public.legal_acceptances
        WHERE user_id = v_uid AND document_id = v_doc.id AND restaurant_id IS NULL
        LIMIT 1;
    ELSE
        SELECT id INTO v_acc_id
        FROM public.legal_acceptances
        WHERE user_id = v_uid AND document_id = v_doc.id AND restaurant_id = p_restaurant_id
        LIMIT 1;
    END IF;

    IF v_acc_id IS NULL THEN
        INSERT INTO public.legal_acceptances (
            user_id, restaurant_id, document_id, accepted_at, ip_hash, app_version
        ) VALUES (
            v_uid, p_restaurant_id, v_doc.id, clock_timestamp(), p_ip_hash, p_app_version
        )
        RETURNING id INTO v_acc_id;
    END IF;

    IF p_kind = 'CUSTOMER_TERMS' THEN
        UPDATE public.profiles SET terms_version = v_doc.version WHERE id = v_uid;
    ELSIF p_kind = 'PRIVACY_POLICY' THEN
        UPDATE public.profiles SET privacy_policy_version = v_doc.version, privacy_accepted_at = clock_timestamp() WHERE id = v_uid;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'acceptance_id', v_acc_id,
        'document_id', v_doc.id,
        'kind', v_doc.kind,
        'version', v_doc.version
    );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_legal_document_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_legal_document_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_legal_acceptance_status_secure(
    p_restaurant_id VARCHAR(80) DEFAULT NULL,
    p_language      VARCHAR(10) DEFAULT 'en'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_lang VARCHAR(10) := CASE WHEN p_language = 'sw' THEN 'sw' ELSE 'en' END;
    v_terms RECORD;
    v_privacy RECORD;
    v_merchant RECORD;
    v_terms_acc BOOLEAN := FALSE;
    v_privacy_acc BOOLEAN := FALSE;
    v_merchant_acc BOOLEAN := FALSE;
    v_merchant_any_acc BOOLEAN := FALSE;
    v_grace_until TIMESTAMPTZ := NULL;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_terms FROM public.legal_documents
    WHERE kind = 'CUSTOMER_TERMS' AND language = v_lang
    ORDER BY published_at DESC LIMIT 1;

    SELECT * INTO v_privacy FROM public.legal_documents
    WHERE kind = 'PRIVACY_POLICY' AND language = v_lang
    ORDER BY published_at DESC LIMIT 1;

    SELECT * INTO v_merchant FROM public.legal_documents
    WHERE kind = 'MERCHANT_AGREEMENT' AND language = v_lang
    ORDER BY published_at DESC LIMIT 1;

    IF v_terms.id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.user_id = v_uid AND ld.kind = 'CUSTOMER_TERMS' AND ld.version = v_terms.version
        ) INTO v_terms_acc;
    END IF;

    IF v_privacy.id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.user_id = v_uid AND ld.kind = 'PRIVACY_POLICY' AND ld.version = v_privacy.version
        ) INTO v_privacy_acc;
    END IF;

    IF p_restaurant_id IS NOT NULL AND v_merchant.id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.restaurant_id = p_restaurant_id AND ld.kind = 'MERCHANT_AGREEMENT' AND ld.version = v_merchant.version
        ) INTO v_merchant_acc;

        SELECT EXISTS (
            SELECT 1 FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.restaurant_id = p_restaurant_id AND ld.kind = 'MERCHANT_AGREEMENT'
        ) INTO v_merchant_any_acc;

        IF NOT v_merchant_acc AND v_merchant_any_acc THEN
            v_grace_until := v_merchant.published_at + INTERVAL '14 days';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'customer_terms_version', v_terms.version,
        'customer_terms_accepted', v_terms_acc,
        'privacy_policy_version', v_privacy.version,
        'privacy_policy_accepted', v_privacy_acc,
        'merchant_agreement_version', v_merchant.version,
        'merchant_agreement_accepted', v_merchant_acc,
        'merchant_needs_reaccept', (p_restaurant_id IS NOT NULL AND NOT v_merchant_acc),
        'merchant_in_grace_period', (v_grace_until IS NOT NULL AND clock_timestamp() <= v_grace_until),
        'merchant_grace_until', v_grace_until
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_legal_acceptance_status_secure(VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_legal_acceptance_status_secure(VARCHAR, VARCHAR) TO authenticated, service_role;

-- 3. Enforce Merchant Agreement acceptance before going live (copied from 20261215000009, diff only)
CREATE OR REPLACE FUNCTION public.approve_restaurant_launch(
    p_restaurant_id VARCHAR(80),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
    v_readiness JSONB;
    v_latest_merchant_version VARCHAR(40);
    v_has_merchant_acceptance BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    LOCK TABLE public.restaurant_branches, public.branch_operating_hours, public.menu_items,
      public.branch_delivery_pricing, public.restaurant_verification_documents,
      public.merchant_payout_destinations, public.merchant_payout_destination_secrets IN SHARE MODE;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    IF v_rest.owner_id = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot approve launch for their own restaurant.';
    END IF;

    IF v_rest.launch_status IS DISTINCT FROM 'GO_LIVE_REVIEW'
       OR v_rest.verification_status = 'SUSPENDED'
       OR v_rest.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Restaurant must be in GO_LIVE_REVIEW and not suspended or archived';
    END IF;

    SELECT version INTO v_latest_merchant_version
    FROM public.legal_documents
    WHERE kind = 'MERCHANT_AGREEMENT'
    ORDER BY published_at DESC
    LIMIT 1;

    IF v_latest_merchant_version IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.restaurant_id = p_restaurant_id
              AND ld.kind = 'MERCHANT_AGREEMENT'
              AND ld.version = v_latest_merchant_version
        ) INTO v_has_merchant_acceptance;

        IF NOT v_has_merchant_acceptance THEN
            RAISE EXCEPTION '400 MERCHANT_AGREEMENT_REQUIRED: Restaurant owner must accept the current Merchant Agreement (%) before going live.', v_latest_merchant_version;
        END IF;
    END IF;

    v_readiness := public.get_restaurant_launch_readiness(p_restaurant_id);
    IF (v_readiness->>'can_submit_for_review')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Launch readiness failed: %', v_readiness->'missing_requirements';
    END IF;

    IF (v_readiness->>'has_verified_payout_destination')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION '400 Bad Request: Payout account name must be verified to match owner or business before launch approval.';
    END IF;

    UPDATE public.restaurants
    SET is_verified = TRUE,
        verification_status = 'VERIFIED',
        launch_status = 'PUBLISHED',
        is_published = TRUE,
        is_active = TRUE,
        is_open = FALSE,
        launched_at = COALESCE(launched_at, v_now),
        updated_at = v_now
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'APPROVE_RESTAURANT_LAUNCH',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'notes', p_notes,
            'approved_by', auth.uid(),
            'launch_status', 'PUBLISHED',
            'launched_at', COALESCE(v_rest.launched_at, v_now)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'launch_status', 'PUBLISHED',
        'is_published', TRUE,
        'is_open', FALSE,
        'launched_at', COALESCE(v_rest.launched_at, v_now)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 4. "Download my data": export_my_data_secure (once per 24h rate limit; strict auth.uid() scope; no card data)
CREATE TABLE IF NOT EXISTS public.data_export_requests (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_data_export_requests_user_time
    ON public.data_export_requests(user_id, requested_at DESC);

ALTER TABLE public.data_export_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own data_export_requests" ON public.data_export_requests;
CREATE POLICY "Users read own data_export_requests"
    ON public.data_export_requests FOR SELECT TO authenticated
    USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.export_my_data_secure()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_last_export TIMESTAMPTZ;
    v_profile JSONB;
    v_addresses JSONB;
    v_orders JSONB;
    v_payments JSONB;
    v_reviews JSONB;
    v_consents JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required to download your data.';
    END IF;

    SELECT requested_at INTO v_last_export
    FROM public.data_export_requests
    WHERE user_id = v_uid
      AND requested_at > (clock_timestamp() - INTERVAL '24 hours')
    ORDER BY requested_at DESC
    LIMIT 1;

    IF v_last_export IS NOT NULL THEN
        RAISE EXCEPTION '429 EXPORT_RATE_LIMITED: Data export is limited to once every 24 hours.';
    END IF;

    INSERT INTO public.data_export_requests (user_id, requested_at)
    VALUES (v_uid, clock_timestamp());

    SELECT jsonb_build_object(
        'id', id,
        'full_name', full_name,
        'email', email,
        'phone', phone,
        'location', location,
        'language', language,
        'role', role,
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

    -- Explicitly excludes card numbers, tokens, and provider secrets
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
        'comment', r.comment, 'created_at', r.created_at
    ) ORDER BY r.created_at DESC), '[]'::jsonb)
    INTO v_reviews
    FROM public.reviews r
    WHERE r.user_id = v_uid;

    SELECT jsonb_build_object(
        'legal_acceptances', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'kind', ld.kind,
                'version', ld.version,
                'language', ld.language,
                'restaurant_id', la.restaurant_id,
                'accepted_at', la.accepted_at
            ) ORDER BY la.accepted_at DESC)
            FROM public.legal_acceptances la
            JOIN public.legal_documents ld ON ld.id = la.document_id
            WHERE la.user_id = v_uid
        ), '[]'::jsonb),
        'marketing_consents', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'channel', mc.channel,
                'consented', mc.consented,
                'consented_at', mc.consented_at,
                'withdrawn_at', mc.withdrawn_at
            ))
            FROM public.marketing_consents mc
            WHERE mc.user_id = v_uid
        ), '[]'::jsonb)
    ) INTO v_consents;

    RETURN jsonb_build_object(
        'exported_at', clock_timestamp(),
        'data_controller', 'MloHub Tanzania',
        'profile', COALESCE(v_profile, '{}'::jsonb),
        'addresses', v_addresses,
        'orders', v_orders,
        'payments', v_payments,
        'reviews', v_reviews,
        'consents', v_consents
    );
END;
$$;

REVOKE ALL ON FUNCTION public.export_my_data_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_my_data_secure() TO authenticated, service_role;

-- 5. Retire client_error_events / log_client_error_secure (Sentry is live)
DROP FUNCTION IF EXISTS public.log_client_error_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP TABLE IF EXISTS public.client_error_events CASCADE;
DROP TABLE IF EXISTS public.client_error_logs CASCADE;

-- 5b. Recreate the two functions that still read the dropped table (latest definitions:
--     20261215000007_p5_1_rpcs_ops.sql and 20261220000008_p9_7_pilot_dashboard_and_feedback.sql),
--     changing only the client-error lines so they keep returning the same JSON shape.
CREATE OR REPLACE FUNCTION public.get_admin_system_health_telemetry()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_crons JSONB := '[]'::jsonb;
    v_cron_rec RECORD;
    v_pg_cron_installed BOOLEAN := FALSE;
    v_pg_net_installed BOOLEAN := FALSE;
    v_has_project_url BOOLEAN := FALSE;
    v_has_worker_secret BOOLEAN := FALSE;
    v_vault_ready BOOLEAN := FALSE;
    v_scheduled_count INTEGER := 0;
    v_expected_count INTEGER := 0;
    v_is_scheduled BOOLEAN := FALSE;
    v_last_cron_success TIMESTAMPTZ;
    v_last_hb TIMESTAMPTZ;
    v_last_success TIMESTAMPTZ;
    v_last_error TEXT;
    v_missed_runs INTEGER;
    v_cron_status TEXT;
    v_outbox JSONB;
    v_outbox_http JSONB;
    v_http_last_status INTEGER := NULL;
    v_http_last_error TEXT := NULL;
    v_http_failures_1h INTEGER := 0;
    v_payments_30m JSONB;
    v_open_incidents JSONB;
    v_top_errors_24h JSONB;
    v_errors_24h_total INTEGER := 0;
    v_has_cron_red BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
           AND to_regclass('cron.job') IS NOT NULL
    INTO v_pg_cron_installed;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    INTO v_pg_net_installed;

    BEGIN
        IF to_regclass('vault.secrets') IS NOT NULL THEN
            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROJECT_URL')
            INTO v_has_project_url;

            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
            INTO v_has_worker_secret;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_has_project_url := FALSE;
        v_has_worker_secret := FALSE;
    END;

    v_vault_ready := (v_has_project_url AND v_has_worker_secret);

    FOR v_cron_rec IN
        SELECT * FROM public.mlohub_cron_job_definitions()
    LOOP
        v_expected_count := v_expected_count + 1;
        v_is_scheduled := FALSE;
        v_last_cron_success := NULL;
        v_last_hb := NULL;
        v_last_error := NULL;

        IF v_pg_cron_installed THEN
            BEGIN
                SELECT EXISTS (
                    SELECT 1 FROM cron.job j WHERE j.jobname = v_cron_rec.job_name
                ) INTO v_is_scheduled;

                IF v_is_scheduled THEN
                    v_scheduled_count := v_scheduled_count + 1;
                END IF;

                SELECT MAX(d.end_time)
                INTO v_last_cron_success
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status = 'succeeded';

                SELECT d.return_message
                INTO v_last_error
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status <> 'succeeded'
                ORDER BY d.start_time DESC
                LIMIT 1;
            EXCEPTION WHEN OTHERS THEN
                v_is_scheduled := FALSE;
                v_last_cron_success := NULL;
            END;
        END IF;

        SELECT
            CASE WHEN swh.status IN ('HEALTHY', 'OK') THEN swh.last_heartbeat ELSE NULL END,
            COALESCE(v_last_error, swh.details->>'last_error')
        INTO v_last_hb, v_last_error
        FROM public.system_worker_heartbeats swh
        WHERE swh.worker_name = v_cron_rec.job_name;

        v_last_success := GREATEST(v_last_cron_success, v_last_hb);
        IF v_last_success IS NULL THEN
            v_last_success := COALESCE(v_last_cron_success, v_last_hb);
        END IF;

        IF NOT v_is_scheduled THEN
            v_missed_runs := 0;
            v_cron_status := 'NOT_SCHEDULED';
            v_has_cron_red := TRUE;
        ELSIF v_last_success IS NULL THEN
            v_missed_runs := 2;
            v_cron_status := 'RED';
            v_has_cron_red := TRUE;
        ELSE
            v_missed_runs := GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (v_now - v_last_success)) / 60.0 / v_cron_rec.interval_minutes)::INTEGER
            );
            IF v_missed_runs >= 2 THEN
                v_cron_status := 'RED';
                v_has_cron_red := TRUE;
            ELSIF v_missed_runs = 1 THEN
                v_cron_status := 'AMBER';
            ELSE
                v_cron_status := 'GREEN';
            END IF;
        END IF;

        v_crons := v_crons || jsonb_build_array(
            jsonb_build_object(
                'job_name', v_cron_rec.job_name,
                'label_en', v_cron_rec.label_en,
                'label_sw', v_cron_rec.label_sw,
                'schedule_utc', v_cron_rec.schedule_utc,
                'eat_time_label', v_cron_rec.eat_time_label,
                'expected_interval_minutes', v_cron_rec.interval_minutes,
                'needs_vault', v_cron_rec.needs_vault,
                'is_scheduled', v_is_scheduled,
                'last_success_at', v_last_success,
                'missed_runs', v_missed_runs,
                'status', v_cron_status,
                'last_error', v_last_error
            )
        );
    END LOOP;

    -- Inspect last pg_net outbox HTTP response when pg_net is installed
    IF v_pg_net_installed THEN
        BEGIN
            IF to_regclass('net._http_response') IS NOT NULL THEN
                SELECT r.status_code, COALESCE(r.error_msg, CASE WHEN r.status_code >= 400 THEN left(COALESCE(r.content, ''), 200) ELSE NULL END)
                INTO v_http_last_status, v_http_last_error
                FROM net._http_response r
                ORDER BY r.created DESC
                LIMIT 1;

                SELECT COUNT(*)::INTEGER
                INTO v_http_failures_1h
                FROM net._http_response r
                WHERE r.created >= (v_now - INTERVAL '1 hour')
                  AND (r.status_code IS NULL OR r.status_code >= 400 OR r.error_msg IS NOT NULL);
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_http_last_status := NULL;
            v_http_last_error := NULL;
            v_http_failures_1h := 0;
        END;
    END IF;

    v_outbox_http := jsonb_build_object(
        'last_status_code', v_http_last_status,
        'last_error', v_http_last_error,
        'failures_1h', v_http_failures_1h
    );

    SELECT jsonb_build_object(
        'pending_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PENDING'),
        'processing_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PROCESSING'),
        'failed_last_hour', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER') AND created_at >= (v_now - INTERVAL '1 hour')),
        'dead_letter_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'DEAD_LETTER'),
        'sms_failures_last_hour', (
            (SELECT COUNT(*)::INTEGER FROM public.sms_logs WHERE UPPER(COALESCE(status, '')) IN ('FAILED', 'ERROR', 'UNDELIVERED') AND created_at >= (v_now - INTERVAL '1 hour'))
            +
            (SELECT COUNT(*)::INTEGER FROM public.notification_deliveries WHERE channel::TEXT = 'SMS' AND status::TEXT IN ('FAILED', 'PERMANENTLY_FAILED') AND created_at >= (v_now - INTERVAL '1 hour'))
        )
    ) INTO v_outbox;

    WITH recent_payments AS (
        SELECT
            COALESCE(NULLIF(trim(method_code), ''), payment_method::TEXT, 'UNKNOWN') AS method_key,
            status::TEXT AS pay_status
        FROM public.payments
        WHERE created_at >= (v_now - INTERVAL '30 minutes')
    ),
    by_method AS (
        SELECT
            method_key,
            COUNT(*)::INTEGER AS total_attempts,
            COUNT(*) FILTER (WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::INTEGER AS failed_count
        FROM recent_payments
        GROUP BY method_key
    )
    SELECT jsonb_build_object(
        'total_attempts', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments), 0),
        'failed_count', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED')), 0),
        'error_rate_pct', CASE
            WHEN (SELECT COUNT(*) FROM recent_payments) = 0 THEN 0
            ELSE ROUND(((SELECT COUNT(*) FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::NUMERIC / (SELECT COUNT(*) FROM recent_payments)::NUMERIC) * 100.0, 1)
        END,
        'by_method', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'method', bm.method_key,
                    'total_attempts', bm.total_attempts,
                    'failed_count', bm.failed_count,
                    'error_rate_pct', CASE WHEN bm.total_attempts = 0 THEN 0 ELSE ROUND((bm.failed_count::NUMERIC / bm.total_attempts::NUMERIC) * 100.0, 1) END
                ) ORDER BY bm.failed_count DESC, bm.method_key ASC
            ) FROM by_method bm),
            '[]'::jsonb
        )
    ) INTO v_payments_30m;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason
            ) ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    -- P10-3: the client error table is retired (Sentry is live); keep the response shape for the admin UI.
    v_errors_24h_total := 0;
    v_top_errors_24h := '[]'::jsonb;

    RETURN jsonb_build_object(
        'checked_at', v_now,
        'has_cron_red', v_has_cron_red,
        'cron_summary', jsonb_build_object(
            'scheduled', v_scheduled_count,
            'expected', v_expected_count,
            'pg_cron_installed', v_pg_cron_installed,
            'pg_net_installed', v_pg_net_installed,
            'vault_ready', v_vault_ready,
            'vault', jsonb_build_object(
                'PROJECT_URL', v_has_project_url,
                'NOTIFICATION_WORKER_SECRET', v_has_worker_secret
            )
        ),
        'outbox_http', v_outbox_http,
        'crons', v_crons,
        'outbox', v_outbox,
        'payments_30m', v_payments_30m,
        'open_incidents', v_open_incidents,
        'client_errors_24h_total', v_errors_24h_total,
        'top_client_errors_24h', v_top_errors_24h
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_pilot_dashboard_secure(p_days INTEGER DEFAULT 7)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_days                INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 7), 90));
    v_since               TIMESTAMPTZ := clock_timestamp() - (v_days || ' days')::INTERVAL;
    v_pilot_count         INTEGER := 0;
    v_orders_total        INTEGER := 0;
    v_orders_per_day      NUMERIC(10,2) := 0;
    v_accept_median_sec   INTEGER := NULL;
    v_cancellations       JSONB := '[]'::jsonb;
    v_handoff_total       INTEGER := 0;
    v_handoff_verified    INTEGER := 0;
    v_handoff_pct         NUMERIC(5,1) := 100.0;
    v_sms_escalations     INTEGER := 0;
    v_avg_rating          NUMERIC(3,2) := NULL;
    v_open_cases          INTEGER := 0;
    v_completed_orders    INTEGER := 0;
    v_client_errors_24h   INTEGER := 0;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: ops.view permission required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_pilot_count
    FROM public.restaurants
    WHERE is_pilot = TRUE;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (o.accepted_at - o.created_at))
        ) FILTER (WHERE o.accepted_at IS NOT NULL))::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED' AND COALESCE(o.dining_option, 'Delivery') = 'Delivery')::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED' AND COALESCE(o.dining_option, 'Delivery') = 'Delivery' AND o.handoff_verified = TRUE)::INTEGER
    INTO
        v_orders_total,
        v_completed_orders,
        v_accept_median_sec,
        v_handoff_total,
        v_handoff_verified
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE r.is_pilot = TRUE
      AND o.created_at >= v_since;

    v_orders_per_day := ROUND(v_orders_total::NUMERIC / v_days, 2);
    IF v_handoff_total > 0 THEN
        v_handoff_pct := ROUND((v_handoff_verified::NUMERIC / v_handoff_total) * 100.0, 1);
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('reason_code', t.reason_code, 'count', t.cnt) ORDER BY t.cnt DESC), '[]'::jsonb)
    INTO v_cancellations
    FROM (
        SELECT COALESCE(o.cancellation_reason_code, 'OTHER') AS reason_code, COUNT(*)::INTEGER AS cnt
        FROM public.orders o
        JOIN public.restaurants r ON r.id = o.restaurant_id
        WHERE r.is_pilot = TRUE
          AND o.status = 'CANCELLED'
          AND o.created_at >= v_since
        GROUP BY 1
    ) t;

    SELECT COUNT(*)::INTEGER INTO v_sms_escalations
    FROM public.notification_event_outbox neo
    JOIN public.orders o ON o.id = neo.aggregate_id
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE r.is_pilot = TRUE
      AND neo.event_type = 'ORDER_ACCEPT_ESCALATION'
      AND neo.created_at >= v_since;

    SELECT ROUND(AVG(rv.rating)::NUMERIC, 2) INTO v_avg_rating
    FROM public.reviews rv
    JOIN public.restaurants r ON r.id = rv.restaurant_id
    WHERE r.is_pilot = TRUE
      AND rv.created_at >= v_since;

    SELECT COUNT(*)::INTEGER INTO v_open_cases
    FROM public.support_cases sc
    LEFT JOIN public.restaurants r ON r.id = sc.restaurant_id
    WHERE sc.status NOT IN ('RESOLVED', 'CLOSED')
      AND (COALESCE(r.is_pilot, FALSE) = TRUE OR sc.category = 'PILOT_FEEDBACK');

    -- P10-3: the client error table is retired (Sentry is live).
    v_client_errors_24h := 0;

    RETURN jsonb_build_object(
        'days', v_days,
        'pilot_restaurants_count', v_pilot_count,
        'orders_total', v_orders_total,
        'completed_orders', v_completed_orders,
        'orders_per_day', v_orders_per_day,
        'acceptance_median_seconds', v_accept_median_sec,
        'cancellations_by_reason', v_cancellations,
        'handoff_verified_pct', v_handoff_pct,
        'sms_escalations_count', v_sms_escalations,
        'avg_rating', v_avg_rating,
        'open_support_cases_count', v_open_cases,
        'client_errors_24h', v_client_errors_24h
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.run_data_retention_cleanup()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_otps_deleted INTEGER := 0;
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
        'stale_web_push_deleted', v_push_deleted,
        'rate_limits_deleted', v_rl_deleted
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_data_retention_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_data_retention_cleanup() TO service_role;

-- 6. PDPC retention job: OTP logs > 30d, anonymise cancelled guest orders > 2y, analytics raw events > 13m
CREATE OR REPLACE FUNCTION public.run_p10_3_pdpc_retention_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_otp_deleted INTEGER := 0;
    v_orders_anon INTEGER := 0;
    v_analytics_deleted INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    IF to_regclass('public.otp_challenges') IS NOT NULL THEN
        DELETE FROM public.otp_challenges
        WHERE created_at < (v_now - INTERVAL '30 days');
        GET DIAGNOSTICS v_otp_deleted = ROW_COUNT;
    END IF;

    UPDATE public.orders
    SET delivery_address = '[ANONYMISED]',
        special_instructions = NULL
    WHERE status = 'CANCELLED'
      AND created_at < (v_now - INTERVAL '2 years')
      AND delivery_address IS DISTINCT FROM '[ANONYMISED]';
    GET DIAGNOSTICS v_orders_anon = ROW_COUNT;

    IF to_regclass('public.analytics_events') IS NOT NULL THEN
        DELETE FROM public.analytics_events
        WHERE occurred_at < (v_now - INTERVAL '13 months');
        GET DIAGNOSTICS v_analytics_deleted = ROW_COUNT;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'otp_challenges_deleted', v_otp_deleted,
        'cancelled_orders_anonymised', v_orders_anon,
        'analytics_events_deleted', v_analytics_deleted
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_p10_3_pdpc_retention_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_p10_3_pdpc_retention_job() TO service_role;

-- 7. Recreate mlohub_cron_job_definitions byte-for-byte from 20261220000008 + mlohub_p10_3_pdpc_retention (23 jobs total)
CREATE OR REPLACE FUNCTION public.mlohub_cron_job_definitions()
RETURNS TABLE (
    job_name         TEXT,
    schedule_utc     TEXT,
    command          TEXT,
    label_en         TEXT,
    label_sw         TEXT,
    eat_time_label   TEXT,
    interval_minutes INTEGER,
    needs_vault      BOOLEAN
)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT * FROM (VALUES
        ('auto-cancel-unaccepted-orders', '* * * * *', $cmd$SELECT public.auto_cancel_unaccepted_orders();$cmd$, 'Accept Timeout Auto-Cancel', 'Kufuta oda zisizokubaliwa', 'Every 1 min', 1, FALSE),
        ('check-order-accept-escalation', '* * * * *', $cmd$SELECT public.check_order_accept_escalation_job();$cmd$, 'Order Accept SMS Escalation', 'Tahadhari ya SMS ya kukubali oda', 'Every 1 min', 1, FALSE),
        ('expire-branch-busy-modes', '* * * * *', $cmd$SELECT public.expire_branch_busy_modes();$cmd$, 'Busy Mode Auto-Off', 'Kuzima hali ya shughuli', 'Every 1 min', 1, FALSE),
        ('check-notification-backlog', '* * * * *', $cmd$SELECT public.check_notification_backlog_alert_job();$cmd$, 'Notification Backlog Alert', 'Tahadhari ya mrundikano wa arifa', 'Every 1 min', 1, FALSE),
        ('process-notification-outbox', '10 seconds', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/process-notification-outbox',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Notification Outbox Worker', 'Kutuma arifa na SMS', 'Every 10 s', 1, TRUE),
        ('check-push-receipts', '*/5 * * * *', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/check-push-receipts',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Expo Push Receipts Check', 'Uhakiki wa risiti za push', 'Every 5 min', 5, TRUE),
        ('mlohub-daily-owner-summary', '0 18 * * *', $cmd$SELECT public.dispatch_daily_owner_summaries();$cmd$, 'Daily Owner Summary (21:00 EAT)', 'Muhtasari wa siku (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-pilot-daily-digest', '0 18 * * *', $cmd$SELECT public.dispatch_pilot_daily_digest_job();$cmd$, 'Pilot Daily Digest (21:00 EAT)', 'Muhtasari wa Majaribio (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('cleanup-notification-data', '30 0 * * *', $cmd$SELECT public.cleanup_notification_data_job();$cmd$, 'Notification PDPC Retention (03:30 EAT)', 'Usafishaji wa taarifa za PDPC (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE),
        ('mlohub_daily_stamp_expiry', '45 0 * * *', $cmd$SELECT public.expire_inactive_stamp_cards_job();$cmd$, 'Loyalty Stamp 90d Expiry (03:45 EAT)', 'Kuisha kwa stempu za uaminifu (03:45 EAT)', '03:45 EAT', 1440, FALSE),
        ('mlohub_daily_promo_reconciliation_0615_eat', '15 3 * * *', $cmd$SELECT public.run_daily_promo_reconciliation_job();$cmd$, 'Daily Promo Reconciliation (06:15 EAT)', 'Uhakiki wa ofa za kila siku (06:15 EAT)', '06:15 EAT', 1440, FALSE),
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE),
        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE),
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE),
        ('mlohub_slo_burn_alerts', '*/5 * * * *', $cmd$SELECT public.check_slo_burn_alerts_job();$cmd$, 'SLO Burn Alerts (Every 5 min)', 'Tahadhari za SLO (Kila dakika 5)', 'Every 5 min', 5, FALSE),
        ('mlohub_p10_3_pdpc_retention', '15 1 * * *', $cmd$SELECT public.run_p10_3_pdpc_retention_job();$cmd$, 'PDPC Retention (OTP 30d / Guest 2y / Analytics 13m)', 'Uhifadhi wa PDPC (OTP 30d / Oda 2y / Takwimu 13m)', '04:15 EAT', 1440, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();
