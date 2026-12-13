-- ============================================================================
-- P3-2 Follow-up: Drop stale legacy overloads of transition_restaurant_order
-- Keeps ONLY the authoritative 6-parameter signature from 20261213000005.
-- ============================================================================

DROP FUNCTION IF EXISTS public.transition_restaurant_order(
    VARCHAR,
    public.order_status_enum,
    TEXT,
    INTEGER
);

DROP FUNCTION IF EXISTS public.transition_restaurant_order(
    VARCHAR,
    VARCHAR,
    UUID,
    INTEGER,
    TEXT
);

-- Re-confirm grants on the single authoritative 6-parameter signature
REVOKE ALL ON FUNCTION public.transition_restaurant_order(
    VARCHAR,
    VARCHAR,
    UUID,
    INTEGER,
    TEXT,
    VARCHAR
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.transition_restaurant_order(
    VARCHAR,
    VARCHAR,
    UUID,
    INTEGER,
    TEXT,
    VARCHAR
) TO authenticated, service_role;
