-- ============================================================================
-- P5-2 (Part 1): Unified Support Inbox Schema, Audience Messages, SLA Targets,
--                Safe Non-Blocking Triggers, 6-Source Backfill, Crons & Storage
-- ============================================================================

-- 1. SLA target columns on platform_operational_settings (editable by settings.edit)
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS sla_first_response_p1_min INTEGER NOT NULL DEFAULT 10   CHECK (sla_first_response_p1_min > 0),
    ADD COLUMN IF NOT EXISTS sla_first_response_p2_min INTEGER NOT NULL DEFAULT 30   CHECK (sla_first_response_p2_min > 0),
    ADD COLUMN IF NOT EXISTS sla_first_response_p3_min INTEGER NOT NULL DEFAULT 240  CHECK (sla_first_response_p3_min > 0),
    ADD COLUMN IF NOT EXISTS sla_first_response_p4_min INTEGER NOT NULL DEFAULT 1440 CHECK (sla_first_response_p4_min > 0),
    ADD COLUMN IF NOT EXISTS sla_resolution_p1_min     INTEGER NOT NULL DEFAULT 120  CHECK (sla_resolution_p1_min > 0),
    ADD COLUMN IF NOT EXISTS sla_resolution_p2_min     INTEGER NOT NULL DEFAULT 480  CHECK (sla_resolution_p2_min > 0),
    ADD COLUMN IF NOT EXISTS sla_resolution_p3_min     INTEGER NOT NULL DEFAULT 2880 CHECK (sla_resolution_p3_min > 0),
    ADD COLUMN IF NOT EXISTS sla_resolution_p4_min     INTEGER NOT NULL DEFAULT 4320 CHECK (sla_resolution_p4_min > 0);

-- 2. Gap-free case number counter
CREATE TABLE IF NOT EXISTS public.support_case_number_counters (
    case_year   INTEGER PRIMARY KEY,
    last_number BIGINT NOT NULL DEFAULT 0
);

REVOKE ALL ON public.support_case_number_counters FROM PUBLIC, anon, authenticated;

-- 3. Unified support_cases table
CREATE TABLE IF NOT EXISTS public.support_cases (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_number           VARCHAR(30) NOT NULL UNIQUE,
    source                TEXT NOT NULL CHECK (source IN (
        'ORDER_ISSUE', 'SUPPORT_REQUEST', 'DATA_REPORT', 'REVIEW_REPORT',
        'CASH_INCIDENT', 'DISPUTE', 'RESTAURANT_HELP'
    )),
    source_id             TEXT NULL,
    requester_type        TEXT NOT NULL CHECK (requester_type IN ('CUSTOMER', 'RESTAURANT')),
    requester_user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    order_id              VARCHAR(80) NULL REFERENCES public.orders(id) ON DELETE SET NULL,
    restaurant_id         VARCHAR(80) NULL REFERENCES public.restaurants(id) ON DELETE SET NULL,
    category              TEXT NOT NULL DEFAULT 'GENERAL',
    subject               TEXT NOT NULL,
    priority              TEXT NOT NULL DEFAULT 'P3' CHECK (priority IN ('P1', 'P2', 'P3', 'P4')),
    status                TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN (
        'NEW', 'OPEN', 'WAITING_CUSTOMER', 'WAITING_RESTAURANT', 'RESOLVED', 'CLOSED'
    )),
    assigned_to           UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    first_response_due_at TIMESTAMPTZ NOT NULL,
    resolution_due_at     TIMESTAMPTZ NOT NULL,
    first_responded_at    TIMESTAMPTZ NULL,
    resolved_at           TIMESTAMPTZ NULL,
    closed_at             TIMESTAMPTZ NULL,
    sla_paused_at         TIMESTAMPTZ NULL,
    sla_paused_seconds    INTEGER NOT NULL DEFAULT 0,
    is_backfilled         BOOLEAN NOT NULL DEFAULT FALSE,
    csat_rating           SMALLINT NULL CHECK (csat_rating BETWEEN 1 AND 5),
    csat_comment          TEXT NULL,
    csat_submitted_at     TIMESTAMPTZ NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_support_cases_source UNIQUE (source, source_id)
);

CREATE INDEX IF NOT EXISTS idx_support_cases_status_priority
    ON public.support_cases (status, priority, resolution_due_at ASC);
CREATE INDEX IF NOT EXISTS idx_support_cases_requester
    ON public.support_cases (requester_type, requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_cases_restaurant
    ON public.support_cases (restaurant_id, created_at DESC) WHERE restaurant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_cases_order
    ON public.support_cases (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_cases_assignee
    ON public.support_cases (assigned_to, status) WHERE assigned_to IS NOT NULL;

ALTER TABLE public.support_cases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read own support cases" ON public.support_cases;
CREATE POLICY "Customers read own support cases"
    ON public.support_cases
    FOR SELECT
    TO authenticated
    USING (requester_type = 'CUSTOMER' AND requester_user_id = auth.uid());

DROP POLICY IF EXISTS "Restaurant members read own restaurant cases" ON public.support_cases;
CREATE POLICY "Restaurant members read own restaurant cases"
    ON public.support_cases
    FOR SELECT
    TO authenticated
    USING (
        restaurant_id IS NOT NULL
        AND public.is_restaurant_member(restaurant_id)
        AND (
            requester_type = 'RESTAURANT'
            OR source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE')
        )
    );

DROP POLICY IF EXISTS "Support staff read support cases" ON public.support_cases;
CREATE POLICY "Support staff read support cases"
    ON public.support_cases
    FOR SELECT
    TO authenticated
    USING (
        (source = 'REVIEW_REPORT' AND public.has_admin_permission('moderation.act'))
        OR (source <> 'REVIEW_REPORT' AND public.has_admin_permission('support.view'))
    );

REVOKE ALL ON public.support_cases FROM PUBLIC, anon;
GRANT SELECT ON public.support_cases TO authenticated;
GRANT ALL ON public.support_cases TO service_role;

-- 4. Audience-isolated case messages
CREATE TABLE IF NOT EXISTS public.support_case_messages (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id          UUID NOT NULL REFERENCES public.support_cases(id) ON DELETE CASCADE,
    author_type      TEXT NOT NULL CHECK (author_type IN ('CUSTOMER', 'RESTAURANT', 'STAFF', 'SYSTEM')),
    author_user_id   UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    audience         TEXT NOT NULL CHECK (audience IN ('CUSTOMER', 'RESTAURANT', 'STAFF')),
    body             TEXT NOT NULL CHECK (length(trim(body)) >= 1),
    attachment_paths TEXT[] NOT NULL DEFAULT '{}'::TEXT[] CHECK (COALESCE(array_length(attachment_paths, 1), 0) <= 3),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_support_case_messages_case
    ON public.support_case_messages (case_id, created_at ASC);

ALTER TABLE public.support_case_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read CUSTOMER audience messages on own cases" ON public.support_case_messages;
CREATE POLICY "Customers read CUSTOMER audience messages on own cases"
    ON public.support_case_messages
    FOR SELECT
    TO authenticated
    USING (
        audience = 'CUSTOMER'
        AND EXISTS (
            SELECT 1 FROM public.support_cases sc
            WHERE sc.id = case_id
              AND sc.requester_type = 'CUSTOMER'
              AND sc.requester_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Restaurant members read RESTAURANT audience messages" ON public.support_case_messages;
CREATE POLICY "Restaurant members read RESTAURANT audience messages"
    ON public.support_case_messages
    FOR SELECT
    TO authenticated
    USING (
        audience = 'RESTAURANT'
        AND EXISTS (
            SELECT 1 FROM public.support_cases sc
            WHERE sc.id = case_id
              AND sc.restaurant_id IS NOT NULL
              AND public.is_restaurant_member(sc.restaurant_id)
        )
    );

DROP POLICY IF EXISTS "Staff read case messages by queue permission" ON public.support_case_messages;
CREATE POLICY "Staff read case messages by queue permission"
    ON public.support_case_messages
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.support_cases sc
            WHERE sc.id = case_id
              AND (
                  (sc.source = 'REVIEW_REPORT' AND public.has_admin_permission('moderation.act'))
                  OR (sc.source <> 'REVIEW_REPORT' AND public.has_admin_permission('support.view'))
              )
        )
    );

REVOKE ALL ON public.support_case_messages FROM PUBLIC, anon;
GRANT SELECT ON public.support_case_messages TO authenticated;
GRANT ALL ON public.support_case_messages TO service_role;

-- 5. Sync failure log (never block source actions)
CREATE TABLE IF NOT EXISTS public.support_case_sync_failures (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source     TEXT NOT NULL,
    source_id  TEXT NULL,
    error_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

REVOKE ALL ON public.support_case_sync_failures FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.support_case_sync_failures TO service_role;

-- 6. Saved replies (EN & SW with {order_number}, {amount} placeholders)
CREATE TABLE IF NOT EXISTS public.support_saved_replies (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug       TEXT NOT NULL UNIQUE,
    title_en   TEXT NOT NULL,
    title_sw   TEXT NOT NULL,
    body_en    TEXT NOT NULL,
    body_sw    TEXT NOT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.support_saved_replies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Support staff read saved replies" ON public.support_saved_replies;
CREATE POLICY "Support staff read saved replies"
    ON public.support_saved_replies
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('support.view') OR public.has_admin_permission('moderation.act'));

REVOKE ALL ON public.support_saved_replies FROM PUBLIC, anon;
GRANT SELECT ON public.support_saved_replies TO authenticated;
GRANT ALL ON public.support_saved_replies TO service_role;

INSERT INTO public.support_saved_replies (slug, title_en, title_sw, body_en, body_sw)
VALUES
    (
        'checking-with-restaurant',
        'Checking with restaurant',
        'Tunawasiliana na mgahawa',
        'Hello! We are contacting the restaurant regarding order {order_number} and will update you shortly.',
        'Habari! Tunawasiliana na mgahawa kuhusu oda {order_number} na tutakujulisha hivi punde.'
    ),
    (
        'refund-initiated',
        'Refund initiated',
        'Marejesho yameanzishwa',
        'We have requested a refund of TZS {amount} for order {order_number}. You will receive an SMS confirmation once completed.',
        'Tumeomba marejesho ya TZS {amount} kwa oda {order_number}. Utapokea ujumbe wa SMS yakikamilika.'
    ),
    (
        'payment-verified',
        'Payment verified',
        'Malipo yamethibitishwa',
        'Your payment of TZS {amount} for order {order_number} has been verified and sent to the kitchen.',
        'Malipo yako ya TZS {amount} kwa oda {order_number} yamethibitishwa na kutumwa jikoni.'
    )
ON CONFLICT (slug) DO NOTHING;

-- 7. Self-help articles (EN & SW, searchable, editable by support staff)
CREATE TABLE IF NOT EXISTS public.help_articles (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug         TEXT NOT NULL UNIQUE,
    topic        TEXT NOT NULL CHECK (topic IN ('payment', 'delivery', 'refund', 'account', 'restaurants')),
    title_en     TEXT NOT NULL,
    title_sw     TEXT NOT NULL,
    body_en      TEXT NOT NULL,
    body_sw      TEXT NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by   UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.help_articles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published help articles" ON public.help_articles;
CREATE POLICY "Public read published help articles"
    ON public.help_articles
    FOR SELECT
    TO anon, authenticated
    USING (is_published = TRUE OR public.has_admin_permission('support.view'));

REVOKE ALL ON public.help_articles FROM PUBLIC;
GRANT SELECT ON public.help_articles TO anon, authenticated;
GRANT ALL ON public.help_articles TO service_role;

INSERT INTO public.help_articles (slug, topic, title_en, title_sw, body_en, body_sw, sort_order)
VALUES
    ('payment-pending', 'payment', 'My mobile money payment is still pending', 'Malipo yangu ya simu bado yanasubiri', 'Confirm the USSD prompt on your phone, wait 60 seconds, then tap "Check status". If money was deducted, tap "I have paid" or open a support request with your order number.', 'Thibitisha ujumbe wa USSD kwenye simu yako, subiri sekunde 60, kisha bonyeza "Angalia hali". Kama pesa imekatwa, bonyeza "Nimeshalipa" au fungua ombi la msaada.', 1),
    ('delivery-late', 'delivery', 'My order is taking longer than expected', 'Oda yangu inachelewa kuliko ilivyotarajiwa', 'You can tap "Remind restaurant" once your order passes its promised time. If you still need help, contact support from the order screen.', 'Unaweza kubonyeza "Kumbusha mgahawa" muda ulioahidiwa ukipita. Bado ukihitaji msaada, wasiliana nasi kupitia ukurasa wa oda.', 2),
    ('refund-timeline', 'refund', 'When will my refund arrive?', 'Marejesho yangu yatafika lini?', 'Once approved, mobile money refunds usually arrive within 24 hours. You can track every step on your order page.', 'Yakishaidhinishwa, marejesho ya simu hufika ndani ya saa 24. Unaweza kufuatilia kila hatua kwenye ukurasa wa oda yako.', 3),
    ('account-phone', 'account', 'How to verify or update my phone number', 'Jinsi ya kuthibitisha au kubadilisha namba ya simu', 'Open Profile > Settings to verify your phone via OTP code. Cash on Delivery requires a verified phone number.', 'Fungua Wasifu > Mipangilio kuthibitisha namba yako kwa msimbo wa OTP. Malipo ya pesa taslimu yanahitaji namba iliyothibitishwa.', 4),
    ('restaurant-portal-help', 'restaurants', 'How to pause orders or mark an item sold out', 'Jinsi ya kusimamisha oda au kuweka chakula kimeisha', 'Open Menu to mark items sold out for 1 hour or today only. Use the Open/Paused switch on Home to pause new orders.', 'Fungua Menyu kuweka chakula kimeisha kwa saa 1 au leo tu. Tumia kitufe cha Wazi/Simamisha kwenye Nyumbani kusimamisha oda mpya.', 5)
ON CONFLICT (slug) DO NOTHING;

-- 8. Private storage bucket for support attachments (JPG/PNG/PDF, max 5 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'support-attachments',
    'support-attachments',
    FALSE,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];

DROP POLICY IF EXISTS "Support attachments upload by case participant or staff" ON storage.objects;
CREATE POLICY "Support attachments upload by case participant or staff"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'support-attachments'
        AND (
            public.has_admin_permission('support.reply')
            OR EXISTS (
                SELECT 1 FROM public.support_cases sc
                WHERE sc.id::TEXT = (storage.foldername(name))[1]
                  AND (
                      (sc.requester_type = 'CUSTOMER' AND sc.requester_user_id = auth.uid())
                      OR (sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(sc.restaurant_id))
                  )
            )
        )
    );

DROP POLICY IF EXISTS "Support attachments read by case participant or staff" ON storage.objects;
CREATE POLICY "Support attachments read by case participant or staff"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'support-attachments'
        AND (
            public.has_admin_permission('support.view')
            OR EXISTS (
                SELECT 1 FROM public.support_cases sc
                WHERE sc.id::TEXT = (storage.foldername(name))[1]
                  AND (
                      (sc.requester_type = 'CUSTOMER' AND sc.requester_user_id = auth.uid())
                      OR (sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(sc.restaurant_id))
                  )
            )
        )
    );

-- 9. Internal helpers: gap-free numbering, priority rules, case creation
CREATE OR REPLACE FUNCTION public._next_support_case_number(p_ts TIMESTAMPTZ DEFAULT clock_timestamp())
RETURNS VARCHAR(30)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_year INTEGER := EXTRACT(YEAR FROM (COALESCE(p_ts, clock_timestamp()) AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_next BIGINT;
BEGIN
    INSERT INTO public.support_case_number_counters (case_year, last_number)
    VALUES (v_year, 0)
    ON CONFLICT (case_year) DO NOTHING;

    UPDATE public.support_case_number_counters
    SET last_number = last_number + 1
    WHERE case_year = v_year
    RETURNING last_number INTO v_next;

    RETURN 'SC-' || v_year::TEXT || '-' || LPAD(v_next::TEXT, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public._compute_support_case_priority(
    p_source TEXT,
    p_category TEXT,
    p_order_id VARCHAR(80)
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ord RECORD;
    v_cat TEXT := upper(COALESCE(p_category, ''));
BEGIN
    IF p_order_id IS NOT NULL THEN
        SELECT status, payment_status INTO v_ord
        FROM public.orders WHERE id = p_order_id;
        IF FOUND THEN
            IF v_cat = 'PAID_NOT_CONFIRMED'
               OR v_ord.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY') THEN
                RETURN 'P1';
            END IF;
        END IF;
    END IF;

    IF p_source IN ('ORDER_ISSUE', 'DISPUTE', 'CASH_INCIDENT')
       OR v_cat IN ('MISSING_ITEMS', 'WRONG_ITEMS', 'REFUND', 'PAYMENT', 'NEVER_ARRIVED', 'LATE') THEN
        RETURN 'P2';
    END IF;

    IF p_source = 'REVIEW_REPORT' OR v_cat = 'FEEDBACK' THEN
        RETURN 'P4';
    END IF;

    RETURN 'P3';
END;
$$;

CREATE OR REPLACE FUNCTION public._create_support_case_internal(
    p_source TEXT,
    p_source_id TEXT,
    p_requester_type TEXT,
    p_requester_user_id UUID,
    p_order_id VARCHAR(80),
    p_restaurant_id VARCHAR(80),
    p_category TEXT,
    p_subject TEXT,
    p_initial_body TEXT,
    p_created_at TIMESTAMPTZ DEFAULT clock_timestamp(),
    p_is_backfilled BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing UUID;
    v_case_id UUID;
    v_case_no VARCHAR(30);
    v_prio TEXT;
    v_cfg RECORD;
    v_fr_min INTEGER;
    v_res_min INTEGER;
    v_created TIMESTAMPTZ := COALESCE(p_created_at, clock_timestamp());
    v_audience TEXT := CASE WHEN p_requester_type = 'RESTAURANT' THEN 'RESTAURANT' ELSE 'CUSTOMER' END;
    v_author_type TEXT := CASE WHEN p_requester_type = 'RESTAURANT' THEN 'RESTAURANT' ELSE 'CUSTOMER' END;
BEGIN
    IF p_source_id IS NOT NULL THEN
        SELECT id INTO v_existing
        FROM public.support_cases
        WHERE source = p_source AND source_id = p_source_id;
        IF v_existing IS NOT NULL THEN
            RETURN v_existing;
        END IF;
    END IF;

    SELECT
        sla_first_response_p1_min, sla_first_response_p2_min, sla_first_response_p3_min, sla_first_response_p4_min,
        sla_resolution_p1_min, sla_resolution_p2_min, sla_resolution_p3_min, sla_resolution_p4_min
    INTO v_cfg
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    v_prio := public._compute_support_case_priority(p_source, p_category, p_order_id);
    v_fr_min := CASE v_prio
        WHEN 'P1' THEN COALESCE(v_cfg.sla_first_response_p1_min, 10)
        WHEN 'P2' THEN COALESCE(v_cfg.sla_first_response_p2_min, 30)
        WHEN 'P4' THEN COALESCE(v_cfg.sla_first_response_p4_min, 1440)
        ELSE COALESCE(v_cfg.sla_first_response_p3_min, 240)
    END;
    v_res_min := CASE v_prio
        WHEN 'P1' THEN COALESCE(v_cfg.sla_resolution_p1_min, 120)
        WHEN 'P2' THEN COALESCE(v_cfg.sla_resolution_p2_min, 480)
        WHEN 'P4' THEN COALESCE(v_cfg.sla_resolution_p4_min, 4320)
        ELSE COALESCE(v_cfg.sla_resolution_p3_min, 2880)
    END;

    v_case_no := public._next_support_case_number(v_created);

    INSERT INTO public.support_cases (
        case_number, source, source_id, requester_type, requester_user_id,
        order_id, restaurant_id, category, subject, priority, status,
        first_response_due_at, resolution_due_at, is_backfilled, created_at, updated_at
    ) VALUES (
        v_case_no, p_source, p_source_id, p_requester_type, p_requester_user_id,
        p_order_id, p_restaurant_id, COALESCE(NULLIF(trim(p_category), ''), 'GENERAL'),
        COALESCE(NULLIF(trim(p_subject), ''), p_source),
        v_prio, 'NEW',
        v_created + make_interval(mins => v_fr_min),
        v_created + make_interval(mins => v_res_min),
        COALESCE(p_is_backfilled, FALSE), v_created, v_created
    )
    ON CONFLICT (source, source_id) DO NOTHING
    RETURNING id INTO v_case_id;

    IF v_case_id IS NULL AND p_source_id IS NOT NULL THEN
        SELECT id INTO v_case_id FROM public.support_cases WHERE source = p_source AND source_id = p_source_id;
        RETURN v_case_id;
    END IF;

    IF p_initial_body IS NOT NULL AND length(trim(p_initial_body)) > 0 THEN
        INSERT INTO public.support_case_messages (
            case_id, author_type, author_user_id, audience, body, created_at
        ) VALUES (
            v_case_id, v_author_type, p_requester_user_id, v_audience, trim(p_initial_body), v_created
        );
    END IF;

    RETURN v_case_id;
END;
$$;

REVOKE ALL ON FUNCTION public._next_support_case_number(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._compute_support_case_priority(TEXT, TEXT, VARCHAR) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._create_support_case_internal(TEXT, TEXT, TEXT, UUID, VARCHAR, VARCHAR, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- 10. Non-blocking triggers on all 6 source tables (pg_trigger_depth guarded; BEGIN..EXCEPTION)
CREATE OR REPLACE FUNCTION public._trg_sync_source_to_support_case()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_source TEXT := TG_ARGV[0];
    v_is_resolved BOOLEAN := FALSE;
    v_source_id TEXT;
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    BEGIN
        IF v_source = 'ORDER_ISSUE' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'ORDER_ISSUE', v_source_id, 'CUSTOMER', NEW.customer_id,
                    NEW.order_id, NEW.restaurant_id, NEW.issue_type,
                    'Order issue: ' || NEW.issue_type,
                    COALESCE(NULLIF(trim(NEW.description), ''), NEW.issue_type),
                    NEW.created_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.status IN ('RESOLVED', 'DECLINED') AND OLD.status IS DISTINCT FROM NEW.status THEN
                v_is_resolved := TRUE;
            END IF;
        ELSIF v_source = 'SUPPORT_REQUEST' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'SUPPORT_REQUEST', v_source_id, 'CUSTOMER', NEW.user_id,
                    NEW.order_id, NULL, 'SUPPORT_TICKET',
                    NEW.subject, NEW.message, NEW.created_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.status = 'RESOLVED' AND OLD.status IS DISTINCT FROM NEW.status THEN
                v_is_resolved := TRUE;
            END IF;
        ELSIF v_source = 'DATA_REPORT' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'DATA_REPORT', v_source_id, 'CUSTOMER', NEW.reporter_user_id,
                    NULL, NEW.restaurant_id, NEW.report_type,
                    'Data report: ' || NEW.report_type, NEW.message, NEW.created_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.status IN ('RESOLVED', 'REJECTED') AND OLD.status IS DISTINCT FROM NEW.status THEN
                v_is_resolved := TRUE;
            END IF;
        ELSIF v_source = 'REVIEW_REPORT' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'REVIEW_REPORT', v_source_id, 'CUSTOMER', NEW.reporter_user_id,
                    NULL, NULL, NEW.reason_code::TEXT,
                    'Review report: ' || NEW.reason_code::TEXT,
                    COALESCE(NULLIF(trim(NEW.details), ''), NEW.reason_code::TEXT),
                    NEW.created_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.status IN ('RESOLVED', 'DISMISSED') AND OLD.status IS DISTINCT FROM NEW.status THEN
                v_is_resolved := TRUE;
            END IF;
        ELSIF v_source = 'CASH_INCIDENT' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'CASH_INCIDENT', v_source_id, 'RESTAURANT', NEW.reported_by,
                    NEW.order_id, NEW.restaurant_id, NEW.reason_code,
                    'Cash incident: ' || NEW.reason_code, NEW.note, NEW.reported_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.admin_reviewed_at IS NOT NULL AND OLD.admin_reviewed_at IS NULL THEN
                v_is_resolved := TRUE;
            END IF;
        ELSIF v_source = 'DISPUTE' THEN
            v_source_id := NEW.id::TEXT;
            IF TG_OP = 'INSERT' THEN
                PERFORM public._create_support_case_internal(
                    'DISPUTE', v_source_id,
                    CASE WHEN NEW.customer_user_id IS NOT NULL THEN 'CUSTOMER' ELSE 'RESTAURANT' END,
                    NEW.opened_by,
                    CASE WHEN NEW.entity_type = 'ORDER' THEN NEW.entity_id ELSE NULL END,
                    NEW.restaurant_id, NEW.dispute_type::TEXT,
                    'Dispute: ' || NEW.reason_code, NEW.description, NEW.opened_at, FALSE
                );
            ELSIF TG_OP = 'UPDATE' AND NEW.status::TEXT IN ('RESOLVED_CUSTOMER', 'RESOLVED_RESTAURANT', 'RESOLVED_PLATFORM', 'PARTIAL_RESOLUTION', 'REJECTED', 'CLOSED') AND OLD.status IS DISTINCT FROM NEW.status THEN
                v_is_resolved := TRUE;
            END IF;
        END IF;

        IF v_is_resolved AND v_source_id IS NOT NULL THEN
            UPDATE public.support_cases
            SET status = 'RESOLVED',
                resolved_at = COALESCE(resolved_at, clock_timestamp()),
                sla_paused_at = NULL,
                updated_at = clock_timestamp()
            WHERE source = v_source
              AND source_id = v_source_id
              AND status NOT IN ('RESOLVED', 'CLOSED');
        END IF;
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.support_case_sync_failures (source, source_id, error_text)
        VALUES (v_source, v_source_id, SQLERRM);
    END;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_p52_sync_order_issue_case ON public.order_issues;
CREATE TRIGGER trg_p52_sync_order_issue_case
    AFTER INSERT OR UPDATE ON public.order_issues
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('ORDER_ISSUE');

DROP TRIGGER IF EXISTS trg_p52_sync_support_ticket_case ON public.support_tickets;
CREATE TRIGGER trg_p52_sync_support_ticket_case
    AFTER INSERT OR UPDATE ON public.support_tickets
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('SUPPORT_REQUEST');

DROP TRIGGER IF EXISTS trg_p52_sync_data_report_case ON public.data_reports;
CREATE TRIGGER trg_p52_sync_data_report_case
    AFTER INSERT OR UPDATE ON public.data_reports
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('DATA_REPORT');

DROP TRIGGER IF EXISTS trg_p52_sync_review_report_case ON public.review_reports;
CREATE TRIGGER trg_p52_sync_review_report_case
    AFTER INSERT OR UPDATE ON public.review_reports
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('REVIEW_REPORT');

DROP TRIGGER IF EXISTS trg_p52_sync_cash_incident_case ON public.customer_cash_incidents;
CREATE TRIGGER trg_p52_sync_cash_incident_case
    AFTER INSERT OR UPDATE ON public.customer_cash_incidents
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('CASH_INCIDENT');

DROP TRIGGER IF EXISTS trg_p52_sync_dispute_case ON public.financial_disputes;
CREATE TRIGGER trg_p52_sync_dispute_case
    AFTER INSERT OR UPDATE ON public.financial_disputes
    FOR EACH ROW EXECUTE FUNCTION public._trg_sync_source_to_support_case('DISPUTE');

-- 11. Backfill OPEN rows from all 6 sources (with original created_at & is_backfilled = TRUE)
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN SELECT * FROM public.order_issues WHERE status IN ('OPEN', 'RESTAURANT_RESPONDED', 'REFUND_REQUESTED', 'ESCALATED') LOOP
        PERFORM public._create_support_case_internal('ORDER_ISSUE', r.id::TEXT, 'CUSTOMER', r.customer_id, r.order_id, r.restaurant_id, r.issue_type, 'Order issue: ' || r.issue_type, COALESCE(r.description, r.issue_type), r.created_at, TRUE);
    END LOOP;
    FOR r IN SELECT * FROM public.support_tickets WHERE status IN ('OPEN', 'IN_PROGRESS') LOOP
        PERFORM public._create_support_case_internal('SUPPORT_REQUEST', r.id::TEXT, 'CUSTOMER', r.user_id, r.order_id, NULL, 'SUPPORT_TICKET', r.subject, r.message, r.created_at, TRUE);
    END LOOP;
    FOR r IN SELECT * FROM public.data_reports WHERE status IN ('OPEN', 'INVESTIGATING') LOOP
        PERFORM public._create_support_case_internal('DATA_REPORT', r.id::TEXT, 'CUSTOMER', r.reporter_user_id, NULL, r.restaurant_id, r.report_type, 'Data report: ' || r.report_type, r.message, r.created_at, TRUE);
    END LOOP;
    FOR r IN SELECT * FROM public.review_reports WHERE status IN ('OPEN', 'INVESTIGATING') LOOP
        PERFORM public._create_support_case_internal('REVIEW_REPORT', r.id::TEXT, 'CUSTOMER', r.reporter_user_id, NULL, NULL, r.reason_code::TEXT, 'Review report: ' || r.reason_code::TEXT, COALESCE(r.details, r.reason_code::TEXT), r.created_at, TRUE);
    END LOOP;
    FOR r IN SELECT * FROM public.customer_cash_incidents WHERE admin_reviewed_at IS NULL LOOP
        PERFORM public._create_support_case_internal('CASH_INCIDENT', r.id::TEXT, 'RESTAURANT', r.reported_by, r.order_id, r.restaurant_id, r.reason_code, 'Cash incident: ' || r.reason_code, r.note, r.reported_at, TRUE);
    END LOOP;
    FOR r IN SELECT * FROM public.financial_disputes WHERE status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW') LOOP
        PERFORM public._create_support_case_internal('DISPUTE', r.id::TEXT, CASE WHEN r.customer_user_id IS NOT NULL THEN 'CUSTOMER' ELSE 'RESTAURANT' END, r.opened_by, CASE WHEN r.entity_type = 'ORDER' THEN r.entity_id ELSE NULL END, r.restaurant_id, r.dispute_type::TEXT, 'Dispute: ' || r.reason_code, r.description, r.opened_at, TRUE);
    END LOOP;
END $$;

-- 12. Recovery & Auto-close cron jobs (service_role / scheduler only)
CREATE OR REPLACE FUNCTION public.sync_missing_support_cases_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    r RECORD;
    v_created INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    FOR r IN
        SELECT oi.* FROM public.order_issues oi
        WHERE NOT EXISTS (SELECT 1 FROM public.support_cases sc WHERE sc.source = 'ORDER_ISSUE' AND sc.source_id = oi.id::TEXT)
    LOOP
        PERFORM public._create_support_case_internal('ORDER_ISSUE', r.id::TEXT, 'CUSTOMER', r.customer_id, r.order_id, r.restaurant_id, r.issue_type, 'Order issue: ' || r.issue_type, COALESCE(r.description, r.issue_type), r.created_at, FALSE);
        v_created := v_created + 1;
    END LOOP;

    FOR r IN
        SELECT st.* FROM public.support_tickets st
        WHERE NOT EXISTS (SELECT 1 FROM public.support_cases sc WHERE sc.source = 'SUPPORT_REQUEST' AND sc.source_id = st.id::TEXT)
    LOOP
        PERFORM public._create_support_case_internal('SUPPORT_REQUEST', r.id::TEXT, 'CUSTOMER', r.user_id, r.order_id, NULL, 'SUPPORT_TICKET', r.subject, r.message, r.created_at, FALSE);
        v_created := v_created + 1;
    END LOOP;

    FOR r IN
        SELECT ci.* FROM public.customer_cash_incidents ci
        WHERE NOT EXISTS (SELECT 1 FROM public.support_cases sc WHERE sc.source = 'CASH_INCIDENT' AND sc.source_id = ci.id::TEXT)
    LOOP
        PERFORM public._create_support_case_internal('CASH_INCIDENT', r.id::TEXT, 'RESTAURANT', r.reported_by, r.order_id, r.restaurant_id, r.reason_code, 'Cash incident: ' || r.reason_code, r.note, r.reported_at, FALSE);
        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'synced_count', v_created);
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_close_resolved_support_cases_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_closed INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    UPDATE public.support_cases sc
    SET status = 'CLOSED',
        closed_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE sc.status = 'RESOLVED'
      AND sc.resolved_at IS NOT NULL
      AND sc.resolved_at < (clock_timestamp() - INTERVAL '72 hours')
      AND NOT EXISTS (
          SELECT 1 FROM public.support_case_messages m
          WHERE m.case_id = sc.id
            AND m.author_type IN ('CUSTOMER', 'RESTAURANT')
            AND m.created_at > sc.resolved_at
      );

    GET DIAGNOSTICS v_closed = ROW_COUNT;
    RETURN jsonb_build_object('success', TRUE, 'closed_count', v_closed);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_missing_support_cases_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_missing_support_cases_job() TO service_role;
REVOKE ALL ON FUNCTION public.auto_close_resolved_support_cases_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_close_resolved_support_cases_job() TO service_role;

DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        FOR v_job_id IN
            SELECT jobid FROM cron.job
            WHERE jobname IN ('mlohub_sync_missing_support_cases', 'mlohub_auto_close_support_cases')
        LOOP
            PERFORM cron.unschedule(v_job_id);
        END LOOP;

        PERFORM cron.schedule('mlohub_sync_missing_support_cases', '15 2 * * *', 'SELECT public.sync_missing_support_cases_job();');
        PERFORM cron.schedule('mlohub_auto_close_support_cases', '30 * * * *', 'SELECT public.auto_close_resolved_support_cases_job();');
    END IF;
END $$;

-- 13. Recreate request_refund_admin_secure (from 20261215000008):
--     Remove legacy role IN ('ADMIN','SUPER_ADMIN') check so SUPPORT role with support.refund_request can call it
CREATE OR REPLACE FUNCTION public.request_refund_admin_secure(
    p_payment_id           VARCHAR(80),
    p_requested_amount_tzs BIGINT,
    p_reason_code          VARCHAR(50),
    p_reason_detail        TEXT,
    p_idempotency_key      TEXT,
    p_admin_user_id        UUID,
    p_affected_items       JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_payment RECORD;
    v_existing_refund RECORD;
    v_already_refunded BIGINT := 0;
    v_refund_id UUID := gen_random_uuid();
BEGIN
    PERFORM public.require_admin_permission_aal2('support.refund_request');

    IF p_admin_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Admin user ID required.';
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' AND p_admin_user_id <> auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: Admin user ID must match authenticated caller.';
    END IF;

    IF p_requested_amount_tzs IS NULL OR p_requested_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Refund amount must be a positive integer.';
    END IF;

    IF length(trim(COALESCE(p_reason_detail, ''))) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Refund reason detail must be at least 5 characters.';
    END IF;

    SELECT * INTO v_existing_refund
    FROM public.refund_requests
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'refund_id', v_existing_refund.id,
            'status', v_existing_refund.status,
            'requested_amount_tzs', v_existing_refund.requested_amount_tzs
        );
    END IF;

    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % not found.', p_payment_id;
    END IF;

    IF v_payment.status NOT IN ('SUCCESS', 'REFUNDED') THEN
        RAISE EXCEPTION '409 Conflict: Cannot refund a payment in status %.', v_payment.status;
    END IF;

    SELECT COALESCE(SUM(requested_amount_tzs), 0) INTO v_already_refunded
    FROM public.refund_requests
    WHERE payment_id = p_payment_id
      AND status IN ('REQUESTED', 'APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED');

    IF (v_already_refunded + p_requested_amount_tzs) > v_payment.amount_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Total refunds (% + %) would exceed payment amount (%).',
            v_already_refunded, p_requested_amount_tzs, v_payment.amount_tzs;
    END IF;

    INSERT INTO public.refund_requests (
        id, payment_id, order_id, reservation_id, customer_user_id, restaurant_id,
        requested_amount_tzs, refund_reason_code, refund_reason_detail,
        affected_items, status, requested_by, idempotency_key, created_at, updated_at
    ) VALUES (
        v_refund_id, v_payment.id, v_payment.order_id, v_payment.reservation_id,
        v_payment.user_id, v_payment.restaurant_id,
        p_requested_amount_tzs, p_reason_code, trim(p_reason_detail),
        COALESCE(p_affected_items, '[]'::jsonb), 'REQUESTED',
        p_admin_user_id, p_idempotency_key, NOW(), NOW()
    );

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        p_admin_user_id::text,
        'REQUEST_REFUND',
        'PAYMENT',
        p_payment_id,
        jsonb_build_object(
            'refund_id', v_refund_id,
            'requested_amount_tzs', p_requested_amount_tzs,
            'reason_code', p_reason_code
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent', FALSE,
        'refund_id', v_refund_id,
        'status', 'REQUESTED',
        'requested_amount_tzs', p_requested_amount_tzs
    );
END;
$$;
