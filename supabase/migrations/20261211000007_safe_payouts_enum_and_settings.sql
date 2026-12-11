-- Migration: 20261211000007_safe_payouts_enum_and_settings.sql
-- Description:
--   Prompt 33 (Part 1 — Enum & Schema):
--   1. Add 'PENDING_APPROVAL' to public.merchant_settlement_status_enum (must be in its own migration).
--   2. Add max_single_payout_tzs (default 2,000,000) and max_daily_payout_tzs (default 10,000,000)
--      to public.platform_operational_settings.
--   3. Add 24-hour cooling columns (changed_at, eligible_for_payout_at) to public.merchant_payout_destinations.
--   4. Add settlement_date + expected_payout_date + unique daily index to public.merchant_settlements.
--   5. Add released_by + requires_super_admin to public.merchant_payouts.

ALTER TYPE public.merchant_settlement_status_enum ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';

ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS max_single_payout_tzs BIGINT NOT NULL DEFAULT 2000000 CHECK (max_single_payout_tzs > 0),
    ADD COLUMN IF NOT EXISTS max_daily_payout_tzs BIGINT NOT NULL DEFAULT 10000000 CHECK (max_daily_payout_tzs >= max_single_payout_tzs);

ALTER TABLE public.merchant_payout_destinations
    ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ADD COLUMN IF NOT EXISTS eligible_for_payout_at TIMESTAMPTZ NOT NULL DEFAULT (clock_timestamp() + INTERVAL '24 hours');

-- Existing verified destinations created prior to this migration remain immediately eligible
UPDATE public.merchant_payout_destinations
SET changed_at = created_at,
    eligible_for_payout_at = created_at
WHERE verification_status = 'VERIFIED'
  AND created_at < clock_timestamp() - INTERVAL '1 minute';

ALTER TABLE public.merchant_settlements
    ADD COLUMN IF NOT EXISTS settlement_date DATE,
    ADD COLUMN IF NOT EXISTS expected_payout_date DATE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_merchant_settlements_daily_unique
    ON public.merchant_settlements (restaurant_id, settlement_date)
    WHERE settlement_date IS NOT NULL;

ALTER TABLE public.merchant_payouts
    ADD COLUMN IF NOT EXISTS released_by UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS requires_super_admin BOOLEAN NOT NULL DEFAULT FALSE;
