-- ============================================================================
-- P10-1: Ensure every public table has RLS enabled and at least one policy
-- ============================================================================

-- 1. Enable RLS on the 4 internal counter/failure tables
ALTER TABLE public.staff_alert_failures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_number_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_case_number_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_case_sync_failures ENABLE ROW LEVEL SECURITY;

-- 2. Explicit service_role-only policies on internal tables (prevents 0-policy RLS tables)
DO $$
DECLARE
    v_tbl TEXT;
    v_pol TEXT;
    v_tables TEXT[] := ARRAY[
        'staff_alert_failures',
        'invoice_number_counters',
        'support_case_number_counters',
        'support_case_sync_failures',
        'merchant_payout_destination_secrets',
        'ai_menu_import_usage',
        'otp_challenges',
        'analytics_events',
        'analytics_funnel_daily',
        'analytics_restaurant_ops_daily',
        'analytics_search_gaps_daily',
        'receipt_number_counters',
        'order_handoff_codes',
        'staff_invitations',
        'feature_flags'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        v_pol := 'service_role_only_' || v_tbl;
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = v_tbl AND policyname = v_pol
        ) THEN
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);',
                v_pol, v_tbl
            );
        END IF;
    END LOOP;
END $$;
