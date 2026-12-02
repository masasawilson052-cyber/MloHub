-- Migration: 20261202000012_application_decision_notification_enums.sql
-- Description:
--   Adds application review decision event types to public.notification_event_type_enum
--   in their own migration (required by PostgreSQL before referencing them in SQL).

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'APPLICATION_APPROVED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'APPLICATION_CHANGES_REQUESTED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'APPLICATION_REJECTED';
