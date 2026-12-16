-- ============================================================================
-- P5-1 (Part 1): Extend public.user_role_enum with staff roles
--   (Enum values must be committed in their own migration before use.)
-- ============================================================================

ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'OPERATIONS';
ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'SUPPORT';
ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'MODERATOR';
ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'ONBOARDING';
ALTER TYPE public.user_role_enum ADD VALUE IF NOT EXISTS 'VIEWER';
