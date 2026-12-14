-- ============================================================================
-- P4-5 Step 1: Add VAT_PAYABLE account type and VAT_COLLECTED entry type
-- In their own migration so Postgres commits enum values before 20261214000017.
-- ============================================================================

ALTER TYPE public.financial_account_type_enum ADD VALUE IF NOT EXISTS 'VAT_PAYABLE';
ALTER TYPE public.financial_entry_type_enum   ADD VALUE IF NOT EXISTS 'VAT_COLLECTED';
