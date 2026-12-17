-- ============================================================================
-- P7-1 (Part 1): Add promotion financial entry types to financial_entry_type_enum
-- Must be in its own migration so subsequent migrations can reference them.
-- ============================================================================

ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'PROMOTION_RESTAURANT_FUNDED';
ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'PROMOTION_PLATFORM_FUNDED';
