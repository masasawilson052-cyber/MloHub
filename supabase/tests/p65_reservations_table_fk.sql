\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-3b SQL Test Pack: reservations.table_id -> restaurant_tables(id) FK
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   user_role_enum          : CUSTOMER, RESTAURANT_OWNER, ADMIN
--   reservations.status     : CHECK (status IN ('PENDING', 'CONFIRMED', 'SEATED', 'CANCELLED', 'NO_SHOW'))
--   restaurant_tables.area  : CHECK (area IN ('INDOOR', 'OUTDOOR', 'QUIET', 'WINDOW'))
-- ============================================================================

CREATE TEMP TABLE _p65_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust     UUID := '11111111-6500-6500-8500-000000000001';
    v_owner    UUID := '11111111-6500-6500-8500-000000000002';
    v_rest     VARCHAR(80) := 'rest_p65_001';
    v_branch   UUID := '22222222-6500-6500-8500-000000000001';
    v_table_id UUID := '33333333-6500-6500-8500-000000000001';
    v_bad_tbl  UUID := '99999999-6500-6500-8500-000000000999';
    v_res_id   VARCHAR(80) := 'res_p65_001';
    v_blocked  BOOLEAN;
    v_tbl_after UUID;
    v_failed   INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@p65.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P65 Cust","phone":"+255712650001"}'::jsonb),
            (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o@p65.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P65 Owner","phone":"+255712650002"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_cust,  'c@p65.test', 'P65 Cust',  '+255712650001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE', 'sw'),
            (v_owner, 'o@p65.test', 'P65 Owner', '+255712650002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE', 'sw')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES (v_rest, 'P65 Bistro', 'p65-bistro', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, cash_enabled, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled, opening_hours
        )
        VALUES (
            v_branch, v_rest, 'Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712650020', -6.7790, 39.2250,
            TRUE, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_tables (id, restaurant_id, branch_id, label, capacity, area, is_active)
        VALUES (v_table_id, v_rest, v_branch, 'T-01', 4, 'INDOOR', TRUE)
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: Non-existent table_id refused; real table_id succeeds; delete sets NULL
    -- ========================================================================
    BEGIN
        v_blocked := FALSE;
        BEGIN
            INSERT INTO public.reservations (
                id, user_id, restaurant_id, branch_id, table_id, party_size, reservation_date, reservation_time, status
            ) VALUES (
                'res_p65_bad', v_cust, v_rest, v_branch, v_bad_tbl, 2, CURRENT_DATE + 1, '19:00', 'CONFIRMED'
            );
        EXCEPTION WHEN foreign_key_violation THEN
            v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN
            RAISE EXCEPTION 'Expected foreign_key_violation for non-existent table_id %', v_bad_tbl;
        END IF;

        -- Positive control: real table_id succeeds
        INSERT INTO public.reservations (
            id, user_id, restaurant_id, branch_id, table_id, party_size, reservation_date, reservation_time, status
        ) VALUES (
            v_res_id, v_cust, v_rest, v_branch, v_table_id, 4, CURRENT_DATE + 1, '19:00', 'CONFIRMED'
        );

        -- Deleting table sets table_id to NULL
        DELETE FROM public.restaurant_tables WHERE id = v_table_id;

        SELECT table_id INTO v_tbl_after FROM public.reservations WHERE id = v_res_id;
        IF v_tbl_after IS NOT NULL THEN
            RAISE EXCEPTION 'Expected table_id to become NULL on table delete, got %', v_tbl_after;
        END IF;

        INSERT INTO _p65_results VALUES (1, 'reservations.table_id FK enforced and ON DELETE SET NULL verified', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p65_results VALUES (1, 'reservations.table_id FK enforced and ON DELETE SET NULL verified', FALSE, SQLERRM);
    END;

    DECLARE r RECORD;
    BEGIN
        FOR r IN SELECT * FROM _p65_results ORDER BY grp LOOP
            IF r.passed THEN
                RAISE NOTICE 'PASS [%]: % — %', r.grp, r.name, r.detail;
            ELSE
                RAISE NOTICE 'FAIL [%]: % — %', r.grp, r.name, r.detail;
            END IF;
        END LOOP;
    END;

    SELECT COUNT(*) INTO v_failed FROM _p65_results WHERE NOT passed;
    IF v_failed > 0 THEN
        RAISE EXCEPTION '% group(s) failed in p65_reservations_table_fk.sql', v_failed;
    END IF;
END $$;

ROLLBACK;
