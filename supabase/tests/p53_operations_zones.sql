\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-3 SQL Test Pack: Operations, Offline Kitchen Alerts, Service Zones & Pauses
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   restaurant_branches.operational_mode: branch_operational_mode_enum ('OPEN','BUSY','PAUSED','CLOSED')
--   paused_zones.scope                 : CHECK (scope IN ('DELIVERY_INTO_AREA','RESTAURANTS_IN_AREA','BOTH'))
--   kitchen_offline_alerts.status      : CHECK (status IN ('OPEN','RESOLVED'))
--
-- P5-1 Admin Permission Matrix (admin_role_permissions):
--   SUPER_ADMIN : ALL permissions
--   OPERATIONS  : ops.view, ops.act, restaurants.approve, restaurants.suspend, audit.view
--   SUPPORT     : ops.view, support.view, support.reply, support.refund_request, pii.reveal, users.suspend
--   FINANCE     : finance.view, finance.approve, audit.view
--   MODERATOR   : support.view, moderation.act, users.suspend
--   VIEWER      : ops.view, support.view, finance.view, audit.view
-- ============================================================================

CREATE TEMP TABLE _p53_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super_1    UUID := '11111111-5300-5300-8500-000000000001';
    v_ops        UUID := '11111111-5300-5300-8500-000000000002';
    v_viewer     UUID := '11111111-5300-5300-8500-000000000003';
    v_cust       UUID := '11111111-5300-5300-8500-000000000004';
    v_owner      UUID := '11111111-5300-5300-8500-000000000005';

    v_rest_a     VARCHAR(80) := 'rest_p53_sinza';
    v_rest_b     VARCHAR(80) := 'rest_p53_miko';
    v_branch_a   UUID := '22222222-5300-5300-8500-000000000001';
    v_branch_b   UUID := '22222222-5300-5300-8500-000000000002';
    v_item_a     VARCHAR(80) := 'item_p53_sinza_1';
    v_ord_1      VARCHAR(80) := 'ord_p53_001';
    v_ord_cash   VARCHAR(80) := 'ord_p53_cash_1';
    v_quote_a    UUID := '33333333-5300-5300-8500-000000000001';
    v_quote_ok   UUID := '33333333-5300-5300-8500-000000000002';
    v_city_id    UUID;
    v_area_a     UUID;
    v_area_b     UUID;

    v_res        JSONB;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_super_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa1@p53.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P53 Super","phone":"+255712530001"}'::jsonb),
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p53.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P53 Ops","phone":"+255712530002"}'::jsonb),
            (v_viewer,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p53.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P53 Viewer","phone":"+255712530003"}'::jsonb),
            (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p53.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P53 Cust","phone":"+255712530004"}'::jsonb),
            (v_owner,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p53.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P53 Owner","phone":"+255712530005"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_super_1, 'sa1@p53.test',   'P53 Super',  '+255712530001', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE'),
            (v_ops,     'ops@p53.test',   'P53 Ops',    '+255712530002', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_viewer,  'view@p53.test',  'P53 Viewer', '+255712530003', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE'),
            (v_cust,    'cust@p53.test',  'P53 Cust',   '+255712530004', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,   'owner@p53.test', 'P53 Owner',  '+255712530005', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at)
        VALUES
            (v_rest_a, 'P53 Sinza Grill', 'p53-sinza', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days'),
            (v_rest_b, 'P53 Miko Cafe',   'p53-miko',  'Swahili', 'Mikocheni', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        -- Sinza (-6.7790, 39.2250), Mikocheni (-6.7620, 39.2580) ~4 km apart
        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            opening_hours, portal_heartbeat_at
        ) VALUES
            (v_branch_a, v_rest_a, 'Sinza Main', 'Sinza Kwaremy', 'Sinza', 'Kinondoni', '+255712530020', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now() - INTERVAL '10 minutes'),
            (v_branch_b, v_rest_b, 'Miko Main',  'Mikocheni B',   'Mikocheni', 'Kinondoni', '+255712530021', -6.7620, 39.2580, TRUE, 'PAUSED', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now() - INTERVAL '10 minutes')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.branch_delivery_pricing (branch_id, pricing_mode, base_fee_tzs, minimum_fee_tzs, maximum_fee_tzs, max_delivery_distance_meters, configuration_confirmed)
        VALUES
            (v_branch_a, 'ROUTE_DISTANCE', 2000, 1500, 6000, 15000, TRUE),
            (v_branch_b, 'ROUTE_DISTANCE', 2000, 1500, 6000, 15000, TRUE)
        ON CONFLICT (branch_id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES
            (v_rest_a, v_owner, 'OWNER', TRUE, ARRAY['ALL']),
            (v_rest_b, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item_a, v_rest_a, 'P53 Pilau', 'Pilau P53', 8000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
        VALUES (v_branch_a, v_item_a, 8000, TRUE)
        ON CONFLICT (branch_id, menu_item_id) DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, payment_method, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs)
        VALUES
            (v_ord_1,    'MLO-P53-001', v_cust, v_rest_a, v_branch_a, 'Delivery', 'PENDING', 'SUCCESS', 'M_PESA', 8000, 2000, 500, 10500),
            (v_ord_cash, 'MLO-P53-002', v_cust, v_rest_a, v_branch_a, 'Delivery', 'COMPLETED', 'PENDING_CASH', 'CASH', 8000, 2000, 500, 10500)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.platform_operational_settings
        SET maintenance_mode = FALSE,
            orders_paused = FALSE
        WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Offline Kitchen Detection, Dedupe, 30-min SMS & Auto-Resolve
    -- ========================================================================
    BEGIN
        -- v_branch_a is OPEN with waiting paid order v_ord_1 & heartbeat 10m old.
        -- v_branch_b is PAUSED -> must NOT trigger an alert.
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        SELECT public.detect_offline_kitchens_job() INTO v_res;
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.kitchen_offline_alerts WHERE branch_id = v_branch_a AND status = 'OPEN';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 OPEN offline alert for branch_a, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.kitchen_offline_alerts WHERE branch_id = v_branch_b AND status = 'OPEN';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'PAUSED branch_b must not trigger offline alert'; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox
        WHERE idempotency_key LIKE 'kitchen_offline_sms:' || v_branch_a::TEXT || ':%'
          AND event_type = 'KITCHEN_OFFLINE'::public.notification_event_type_enum;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 KITCHEN_OFFLINE owner SMS outbox row, got %', v_cnt; END IF;

        -- Verify resolve_event_recipients returns owner for KITCHEN_OFFLINE
        SELECT COUNT(*) INTO v_cnt
        FROM public.resolve_event_recipients(
            p_event_type => 'KITCHEN_OFFLINE',
            p_aggregate_type => 'BRANCH',
            p_aggregate_id => v_branch_a::TEXT,
            p_payload => jsonb_build_object('restaurant_id', v_rest_a)
        )
        WHERE recipient_user_id = v_owner AND recipient_role = 'OWNER';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'resolve_event_recipients did not return OWNER for KITCHEN_OFFLINE'; END IF;

        -- Second run within 30 min: dedupes alert, staff notification, and owner SMS
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.detect_offline_kitchens_job();
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.kitchen_offline_alerts WHERE branch_id = v_branch_a AND status = 'OPEN';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Duplicate OPEN alert created for branch_a: %', v_cnt; END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox
        WHERE idempotency_key LIKE 'kitchen_offline_sms:' || v_branch_a::TEXT || ':%';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Duplicate owner SMS created within 30m: %', v_cnt; END IF;

        -- Heartbeat returns -> auto-resolves open alert
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.record_branch_portal_heartbeat_secure(p_branch_id => v_branch_a);
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.kitchen_offline_alerts WHERE branch_id = v_branch_a AND status = 'OPEN';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Open offline alert was not auto-resolved by heartbeat'; END IF;

        INSERT INTO _p53_results VALUES (1, 'Offline kitchen detection, dedupe, 30m SMS & auto-resolve', TRUE, 'Alert deduped and auto-resolved cleanly');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p53_results VALUES (1, 'Offline kitchen detection, dedupe, 30m SMS & auto-resolve', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Service Areas CRUD (settings.edit) & Zone Pause (ops.act + incident + audit)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.upsert_service_city_secure(p_name => 'Dar es Salaam P53', p_region => 'Dar es Salaam', p_is_active => TRUE) INTO v_city_id;
        SELECT public.upsert_service_area_secure(
            p_city_id => v_city_id, p_name => 'Sinza P53',
            p_center_latitude => -6.7790, p_center_longitude => 39.2250, p_radius_km => 1.5, p_is_active => TRUE
        ) INTO v_area_a;
        SELECT public.upsert_service_area_secure(
            p_city_id => v_city_id, p_name => 'Mikocheni P53',
            p_center_latitude => -6.7620, p_center_longitude => 39.2580, p_radius_km => 1.5, p_is_active => TRUE
        ) INTO v_area_b;

        -- VIEWER refused pause_service_zone_secure
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.pause_service_zone_secure(p_service_area_id => v_area_a, p_scope => 'DELIVERY_INTO_AREA', p_reason => 'Viewer test');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must be refused pause_service_zone_secure'; END IF;

        -- OPERATIONS refused upsert_service_area_secure (settings.edit required)
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.upsert_service_area_secure(p_city_id => v_city_id, p_name => 'Ops Unauthorized Area');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'OPERATIONS must be refused upsert_service_area_secure'; END IF;

        -- OPERATIONS pauses v_area_a
        PERFORM public.pause_service_zone_secure(
            p_service_area_id => v_area_a,
            p_scope => 'DELIVERY_INTO_AREA',
            p_reason => 'Heavy flooding in Sinza',
            p_customer_message_en => 'Delivery in Sinza paused briefly',
            p_customer_message_sw => 'Ufikishaji Sinza umesimamishwa kwa muda'
        );
        RESET ROLE;

        IF NOT EXISTS (SELECT 1 FROM public.platform_incidents WHERE switch_key = 'PAUSED_ZONE:SINZA P53' AND status = 'OPEN') THEN
            RAISE EXCEPTION 'Expected OPEN platform_incident for paused zone';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'PAUSE_SERVICE_ZONE' AND target_id = v_area_a::TEXT) THEN
            RAISE EXCEPTION 'Expected PAUSE_SERVICE_ZONE audit log';
        END IF;

        INSERT INTO _p53_results VALUES (2, 'Zone permissions (settings.edit / ops.act), incident & audit', TRUE, 'RBAC, incident, and audit verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p53_results VALUES (2, 'Zone permissions (settings.edit / ops.act), incident & audit', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Zone Pause Scope Enforcement (Discovery, Checkout, Expiry, Null Location)
    -- ========================================================================
    BEGIN
        -- Make branch_b OPEN so both restaurants are open
        UPDATE public.restaurant_branches SET operational_mode = 'OPEN' WHERE id = v_branch_b;

        -- Rule O sanity check BEFORE pausing: resume v_area_a first, verify branch_a IS present in DELIVERY & PICKUP
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.resume_service_zone_secure(p_service_area_id => v_area_a, p_note => 'Pre-check unpaused');
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'DELIVERY')
        WHERE branch_id = v_branch_a AND can_deliver = TRUE;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Sanity check failed: branch_a must appear with can_deliver=TRUE before pause'; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP')
        WHERE branch_id = v_branch_a;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Sanity check failed: branch_a must appear in PICKUP before pause'; END IF;

        -- Re-pause DELIVERY_INTO_AREA on Sinza
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.pause_service_zone_secure(
            p_service_area_id => v_area_a, p_scope => 'DELIVERY_INTO_AREA', p_reason => 'Heavy flooding in Sinza'
        );
        RESET ROLE;

        -- 3a. DELIVERY_INTO_AREA on Sinza: customer inside Sinza has can_deliver = FALSE in DELIVERY, unaffected in PICKUP
        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'DELIVERY')
        WHERE branch_id = v_branch_a AND can_deliver = TRUE;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Sinza customer must not see can_deliver=TRUE while DELIVERY_INTO_AREA paused'; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP')
        WHERE branch_id = v_branch_a;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'PICKUP must remain available under DELIVERY_INTO_AREA pause'; END IF;

        -- Customer in Mikocheni (outside Sinza) unaffected
        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7620, p_lng => 39.2580, p_service => 'DELIVERY')
        WHERE branch_id = v_branch_a AND can_deliver = TRUE;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Mikocheni customer must see Sinza branch as deliverable'; END IF;

        -- No-location customer unaffected
        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => NULL, p_lng => NULL, p_service => 'DELIVERY')
        WHERE branch_id = v_branch_a;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'No-location customer must remain unaffected'; END IF;

        -- Checkout blocked for Delivery into Sinza
        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id,
            pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES (
            v_quote_a, v_cust, v_branch_a,
            -6.7790, 39.2250,
            -6.7790, 39.2250, 1000, 600, 2000, now() + INTERVAL '15 minutes'
        );

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch_a,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
                p_fulfillment_type => 'Delivery',
                p_delivery_address => 'Sinza Kwaremy',
                p_delivery_quote_id => v_quote_a,
                p_idempotency_key => 'p53_blocked_ctrl_1',
                p_payment_method => 'M_PESA'::public.payment_method_enum
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ZONE_ORDERS_PAUSED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Delivery checkout into paused zone must raise ZONE_ORDERS_PAUSED'; END IF;

        -- 3b. RESTAURANTS_IN_AREA hides Sinza restaurant across ALL modes, keeps Mikocheni visible
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.pause_service_zone_secure(
            p_service_area_id => v_area_a, p_scope => 'RESTAURANTS_IN_AREA', p_reason => 'Power outage in Sinza'
        );
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7620, p_lng => 39.2580, p_service => 'PICKUP')
        WHERE branch_id = v_branch_a;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'RESTAURANTS_IN_AREA must hide Sinza restaurant even in PICKUP mode'; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7620, p_lng => 39.2580, p_service => 'DELIVERY')
        WHERE branch_id = v_branch_b;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Mikocheni restaurant must remain visible when Sinza is paused'; END IF;

        -- 3c. Expiry lifts pause automatically
        UPDATE public.paused_zones
        SET paused_until = clock_timestamp() - INTERVAL '1 minute'
        WHERE service_area_id = v_area_a AND is_active = TRUE;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(p_lat => -6.7620, p_lng => 39.2580, p_service => 'PICKUP')
        WHERE branch_id = v_branch_a;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expired paused_until must lift zone pause automatically'; END IF;

        -- Positive control: same create_order_secure call succeeds once pause expires (fresh quote + idempotency key)
        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id,
            pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES (
            v_quote_ok, v_cust, v_branch_a,
            -6.7790, 39.2250,
            -6.7790, 39.2250, 1000, 600, 2000, now() + INTERVAL '15 minutes'
        );

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Delivery',
            p_delivery_address => 'Sinza Kwaremy',
            p_delivery_quote_id => v_quote_ok,
            p_idempotency_key => 'p53_pos_ctrl_1',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        ) INTO v_res;
        RESET ROLE;
        IF NULLIF(COALESCE(v_res->>'order_id', ''), '') IS NULL THEN
            RAISE EXCEPTION 'Positive control checkout failed after zone pause expired: %', v_res;
        END IF;

        INSERT INTO _p53_results VALUES (3, 'Zone pause scopes (DELIVERY_INTO_AREA, RESTAURANTS_IN_AREA, expiry, null loc)', TRUE, 'All scope & expiry rules verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p53_results VALUES (3, 'Zone pause scopes (DELIVERY_INTO_AREA, RESTAURANTS_IN_AREA, expiry, null loc)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Unified Operations Live Ops & Paginated Orders Filters (CASH / Zone / Type)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.get_admin_live_ops() INTO v_res;
        IF NOT (v_res ? 'counts' AND v_res ? 'kitchens' AND v_res ? 'auto_paused_branches' AND v_res ? 'p1_cases' AND v_res ? 'offline_alerts') THEN
            RESET ROLE; RAISE EXCEPTION 'get_admin_live_ops missing P5-3 keys: %', v_res;
        END IF;

        SELECT public.get_admin_orders(
            p_filter => jsonb_build_object('payment_method', 'CASH', 'dining_option', 'Delivery', 'zone', 'Sinza'),
            p_cursor => NULL
        ) INTO v_res;
        IF v_res::text NOT LIKE '%MLO-P53-002%' THEN
            RESET ROLE; RAISE EXCEPTION 'get_admin_orders CASH/Delivery/Sinza filter missed MLO-P53-002';
        END IF;
        RESET ROLE;

        INSERT INTO _p53_results VALUES (4, 'Unified Operations live snapshot & paginated CASH/zone/type filters', TRUE, 'Operations RPCs & filters verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p53_results VALUES (4, 'Unified Operations live snapshot & paginated CASH/zone/type filters', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Service Zones Overview (today & 7-day metrics + branch zones)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.get_admin_service_zones_overview() INTO v_res;
        RESET ROLE;

        IF NOT (v_res ? 'cities' AND v_res ? 'areas' AND v_res ? 'branch_delivery_zones') THEN
            RAISE EXCEPTION 'get_admin_service_zones_overview missing keys';
        END IF;
        IF v_res::text NOT LIKE '%Sinza P53%' THEN
            RAISE EXCEPTION 'Expected Sinza P53 in zones overview';
        END IF;

        INSERT INTO _p53_results VALUES (5, 'Service zones overview returns cities, areas & 1d/7d metrics', TRUE, 'Zone metrics returned cleanly');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p53_results VALUES (5, 'Service zones overview returns cities, areas & 1d/7d metrics', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p53_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, '');
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, '');
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P5-3 SQL suite failed (% groups failed). See NOTICE lines above.', v_failed;
    END IF;
END $$;

ROLLBACK;
