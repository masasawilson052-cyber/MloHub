-- ============================================================================
-- P5-5 Migration 1: Add staff alert & daily digest notification event types
-- Kept in its own migration so enum values are committed before functions use them.
-- ============================================================================

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_NEW_APPLICATION';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_SLA_BREACH';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_PAYOUTS_PAUSED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_KITCHEN_OFFLINE';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_CASH_LIMIT_REACHED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_RECONCILIATION_MISMATCH';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_DAILY_DIGEST';
