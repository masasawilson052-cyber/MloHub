-- ============================================================================
-- P5-0 Step 1: Add FINANCE to public.user_role_enum
-- Placed in its own migration so Postgres commits the new enum value before
-- 20261215000003 references 'FINANCE' on profiles.role / profiles.roles.
-- ============================================================================

ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'FINANCE';
