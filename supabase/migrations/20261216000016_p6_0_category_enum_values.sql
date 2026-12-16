-- ============================================================================
-- P6-0 Migration 1: Expand notification_category_enum for canonical routing
-- Enum-only migration so values are committed before functions/templates use them.
-- ============================================================================

ALTER TYPE public.notification_category_enum ADD VALUE IF NOT EXISTS 'RESERVATION';
ALTER TYPE public.notification_category_enum ADD VALUE IF NOT EXISTS 'REVIEW';
ALTER TYPE public.notification_category_enum ADD VALUE IF NOT EXISTS 'SECURITY';
ALTER TYPE public.notification_category_enum ADD VALUE IF NOT EXISTS 'STAFF';
ALTER TYPE public.notification_category_enum ADD VALUE IF NOT EXISTS 'PROMOTION';
