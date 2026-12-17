-- ============================================================================
-- P6-5 Enum-Only Migration: Add ADMIN_NOTIFICATION_BACKLOG to notification_event_type_enum
-- ============================================================================

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_NOTIFICATION_BACKLOG';
