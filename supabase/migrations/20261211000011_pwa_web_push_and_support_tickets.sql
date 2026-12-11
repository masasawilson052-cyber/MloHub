-- =============================================================================
-- Migration: 20261211000011_pwa_web_push_and_support_tickets.sql
-- Prompt 37: Web Push subscriptions (VAPID, RLS own rows only),
--            platform-managed support contact (phone & WhatsApp) exposed via
--            get_public_platform_switches(), and in-app support tickets fallback.
-- =============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. WEB PUSH SUBSCRIPTIONS TABLE (RLS: own rows only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    endpoint    TEXT NOT NULL,
    keys        JSONB NOT NULL,
    user_agent  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_web_push_user_endpoint UNIQUE (user_id, endpoint),
    CONSTRAINT chk_web_push_keys_object CHECK (
        jsonb_typeof(keys) = 'object'
        AND length(COALESCE(keys->>'p256dh', '')) > 10
        AND length(COALESCE(keys->>'auth', '')) > 5
    )
);

CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_user
    ON public.web_push_subscriptions (user_id, created_at DESC);

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.web_push_subscriptions FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Users manage own web push subscriptions" ON public.web_push_subscriptions;
CREATE POLICY "Users manage own web push subscriptions"
    ON public.web_push_subscriptions
    FOR ALL
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.web_push_subscriptions TO authenticated;
GRANT ALL ON public.web_push_subscriptions TO service_role;

-- ----------------------------------------------------------------------------
-- 2. SUPPORT WHATSAPP & PHONE IN platform_operational_settings
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS support_whatsapp VARCHAR(40) NOT NULL DEFAULT '';

-- Update get_public_platform_switches() to include public support_contact
CREATE OR REPLACE FUNCTION public.get_public_platform_switches()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_banner_active BOOLEAN := FALSE;
BEGIN
    SELECT
        maintenance_mode,
        orders_paused,
        paused_zones,
        disabled_payment_methods,
        restaurant_applications_enabled,
        customer_banner_enabled,
        customer_banner_en,
        customer_banner_sw,
        customer_banner_ends_at,
        support_phone,
        support_whatsapp,
        support_email,
        support_hours,
        updated_at
    INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'maintenance_mode', FALSE,
            'orders_paused', FALSE,
            'paused_zones', '[]'::jsonb,
            'disabled_payment_methods', '[]'::jsonb,
            'restaurant_applications_enabled', TRUE,
            'customer_banner', jsonb_build_object(
                'enabled', FALSE, 'text_en', '', 'text_sw', '', 'ends_at', NULL
            ),
            'support_contact', jsonb_build_object(
                'phone', '', 'whatsapp', '', 'email', '', 'hours', ''
            ),
            'updated_at', v_now
        );
    END IF;

    v_banner_active := COALESCE(v_row.customer_banner_enabled, FALSE)
        AND (v_row.customer_banner_ends_at IS NULL OR v_row.customer_banner_ends_at > v_now)
        AND (length(trim(COALESCE(v_row.customer_banner_en, ''))) > 0 OR length(trim(COALESCE(v_row.customer_banner_sw, ''))) > 0);

    RETURN jsonb_build_object(
        'maintenance_mode', COALESCE(v_row.maintenance_mode, FALSE),
        'orders_paused', COALESCE(v_row.orders_paused, FALSE),
        'paused_zones', to_jsonb(COALESCE(v_row.paused_zones, '{}'::TEXT[])),
        'disabled_payment_methods', to_jsonb(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])),
        'restaurant_applications_enabled', COALESCE(v_row.restaurant_applications_enabled, TRUE),
        'customer_banner', jsonb_build_object(
            'enabled', v_banner_active,
            'text_en', COALESCE(v_row.customer_banner_en, ''),
            'text_sw', COALESCE(v_row.customer_banner_sw, ''),
            'ends_at', v_row.customer_banner_ends_at
        ),
        'support_contact', jsonb_build_object(
            'phone', COALESCE(NULLIF(trim(v_row.support_phone), '+255 700 000 000'), ''),
            'whatsapp', COALESCE(trim(v_row.support_whatsapp), ''),
            'email', COALESCE(trim(v_row.support_email), ''),
            'hours', COALESCE(trim(v_row.support_hours), '')
        ),
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_switches() TO anon, authenticated, service_role;

-- Admin AAL2 RPC to update support phone & WhatsApp cleanly
CREATE OR REPLACE FUNCTION public.update_support_contact_secure(
    p_support_phone    TEXT,
    p_support_whatsapp TEXT,
    p_reason           TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;
    IF length(trim(COALESCE(p_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Reason required (minimum 4 characters).';
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Admin')
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_actor;

    UPDATE public.platform_operational_settings
    SET support_phone = trim(COALESCE(p_support_phone, '')),
        support_whatsapp = trim(COALESCE(p_support_whatsapp, '')),
        updated_by = v_actor,
        updated_at = v_now,
        change_reason = trim(p_reason)
    WHERE id = TRUE;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::TEXT,
        v_actor_name,
        'SUPPORT_CONTACT_UPDATED',
        'PLATFORM_SETTINGS',
        'support_contact',
        jsonb_build_object(
            'support_phone', trim(COALESCE(p_support_phone, '')),
            'support_whatsapp', trim(COALESCE(p_support_whatsapp, '')),
            'reason', trim(p_reason)
        ),
        v_now
    );

    RETURN jsonb_build_object('success', TRUE, 'switches', public.get_public_platform_switches());
END;
$$;

REVOKE ALL ON FUNCTION public.update_support_contact_secure(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_support_contact_secure(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. SUPPORT TICKETS TABLE (Fallback when support WhatsApp & phone are empty)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_tickets (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    order_id     VARCHAR(80) REFERENCES public.orders(id) ON DELETE SET NULL,
    subject      TEXT NOT NULL CHECK (length(trim(subject)) >= 3),
    message      TEXT NOT NULL CHECK (length(trim(message)) >= 5),
    contact_info TEXT,
    status       TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
    admin_notes  TEXT,
    resolved_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    resolved_at  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
    ON public.support_tickets (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user
    ON public.support_tickets (user_id, created_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.support_tickets FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Users read own support tickets" ON public.support_tickets;
CREATE POLICY "Users read own support tickets"
    ON public.support_tickets
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users create own support tickets" ON public.support_tickets;
CREATE POLICY "Users create own support tickets"
    ON public.support_tickets
    FOR INSERT
    TO authenticated
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins update support tickets" ON public.support_tickets;
CREATE POLICY "Admins update support tickets"
    ON public.support_tickets
    FOR UPDATE
    TO authenticated
    USING (public.is_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON public.support_tickets TO authenticated;
GRANT ALL ON public.support_tickets TO service_role;

CREATE OR REPLACE FUNCTION public.create_support_ticket_secure(
    p_subject      TEXT,
    p_message      TEXT,
    p_order_id     VARCHAR(80) DEFAULT NULL,
    p_contact_info TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_id UUID;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Sign in required to send a support message.';
    END IF;
    IF length(trim(COALESCE(p_subject, ''))) < 3 OR length(trim(COALESCE(p_message, ''))) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Please provide a subject and message.';
    END IF;

    INSERT INTO public.support_tickets (user_id, order_id, subject, message, contact_info)
    VALUES (v_actor, p_order_id, trim(p_subject), trim(p_message), NULLIF(trim(COALESCE(p_contact_info, '')), ''))
    RETURNING id INTO v_id;

    RETURN jsonb_build_object('success', TRUE, 'ticket_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_support_ticket_secure(TEXT, TEXT, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_support_ticket_secure(TEXT, TEXT, VARCHAR, TEXT) TO authenticated, service_role;

COMMIT;
