-- Migration: 20261202000009_application_draft_and_notification_enum.sql
-- Description:
--   1. Dedicated enum migration adding 'APPLICATION_SUBMITTED' to
--      public.notification_event_type_enum (must commit before referencing in functions/templates).
--   2. Ensures restaurant_applications status check constraint includes 'DRAFT'
--      and creates public.restaurant_application_status_enum with 'DRAFT'.

ALTER TYPE public.notification_event_type_enum
    ADD VALUE IF NOT EXISTS 'APPLICATION_SUBMITTED';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'restaurant_application_status_enum'
    ) THEN
        CREATE TYPE public.restaurant_application_status_enum AS ENUM (
            'DRAFT',
            'PENDING',
            'SUBMITTED',
            'UNDER_REVIEW',
            'CHANGES_REQUESTED',
            'APPROVED',
            'REJECTED'
        );
    END IF;
END $$;

ALTER TYPE public.restaurant_application_status_enum
    ADD VALUE IF NOT EXISTS 'DRAFT';

ALTER TABLE public.restaurant_applications
    DROP CONSTRAINT IF EXISTS restaurant_applications_status_check;

ALTER TABLE public.restaurant_applications
    ADD CONSTRAINT restaurant_applications_status_check
    CHECK (
        status IN (
            'DRAFT',
            'PENDING',
            'SUBMITTED',
            'UNDER_REVIEW',
            'CHANGES_REQUESTED',
            'APPROVED',
            'REJECTED'
        )
    );
