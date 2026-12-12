-- Local Supabase SQL verification for Prompt P0-1 safety fixes.
-- Pinned to 127.0.0.1:54322 by npm run test:p0-1:sql (never run against production).
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
    -- 1. Verify column-level SELECT privilege on branch_menu_items excludes daily_limit
    IF has_column_privilege('anon', 'public.branch_menu_items', 'daily_limit', 'SELECT') THEN
        RAISE EXCEPTION 'FAIL: anon must NOT have SELECT on branch_menu_items.daily_limit';
    END IF;
    IF has_column_privilege('authenticated', 'public.branch_menu_items', 'daily_limit', 'SELECT') THEN
        RAISE EXCEPTION 'FAIL: authenticated must NOT have SELECT on branch_menu_items.daily_limit';
    END IF;
    IF NOT has_column_privilege('anon', 'public.branch_menu_items', 'price_tzs', 'SELECT') THEN
        RAISE EXCEPTION 'FAIL: anon must retain SELECT on branch_menu_items.price_tzs';
    END IF;

    -- 2. Verify branch_menu_item_overrides view excludes daily_limit
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'branch_menu_item_overrides'
          AND column_name = 'daily_limit'
    ) THEN
        RAISE EXCEPTION 'FAIL: branch_menu_item_overrides must not expose daily_limit';
    END IF;

    -- 3. Verify authenticated cannot UPDATE price_tzs directly on menu_items or branch_menu_items
    IF has_column_privilege('authenticated', 'public.menu_items', 'price_tzs', 'UPDATE') THEN
        RAISE EXCEPTION 'FAIL: authenticated must NOT have UPDATE on menu_items.price_tzs';
    END IF;
    IF has_column_privilege('authenticated', 'public.branch_menu_items', 'price_tzs', 'UPDATE') THEN
        RAISE EXCEPTION 'FAIL: authenticated must NOT have UPDATE on branch_menu_items.price_tzs';
    END IF;
    IF NOT has_table_privilege('authenticated', 'public.menu_items', 'INSERT') THEN
        RAISE EXCEPTION 'FAIL: authenticated must retain INSERT on menu_items for new dishes';
    END IF;
    IF NOT has_column_privilege('authenticated', 'public.menu_items', 'description_en', 'UPDATE') THEN
        RAISE EXCEPTION 'FAIL: authenticated must retain UPDATE on non-price menu_items columns';
    END IF;

    -- 4. Verify phone swap columns & audited base-price RPC exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'restaurant_applications' AND column_name = 'verified_phone'
    ) THEN
        RAISE EXCEPTION 'FAIL: restaurant_applications.verified_phone column missing';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'otp_challenges' AND column_name = 'verified_by_user_id'
    ) THEN
        RAISE EXCEPTION 'FAIL: otp_challenges.verified_by_user_id column missing';
    END IF;
    IF to_regprocedure('public.update_menu_item_base_price_secure(character varying,integer,boolean)') IS NULL THEN
        RAISE EXCEPTION 'FAIL: update_menu_item_base_price_secure RPC missing';
    END IF;

    RAISE NOTICE 'PASS: All P0-1 SQL privilege and schema invariants verified.';
END $$;

ROLLBACK;
