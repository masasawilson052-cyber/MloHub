-- ============================================================================
-- MLOHUB NOTIFICATION SYSTEM: ISSUE & REFUND EVENT TYPE ENUM VALUES
-- ============================================================================
-- Dedicated migration committing new enum values to notification_event_type_enum
-- so they can be referenced in functions and templates in subsequent migrations.
-- ============================================================================

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_ISSUE_RESPONDED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'REFUND_REQUESTED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'REFUND_PROCESSED';
