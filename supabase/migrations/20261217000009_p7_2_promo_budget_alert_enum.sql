-- ============================================================================
-- P7-2 (Part 1): Add ADMIN_PROMO_BUDGET_80 to notification_event_type_enum
-- ============================================================================

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_PROMO_BUDGET_80';
