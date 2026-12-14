-- Migration: 20261214000006_p4_2_cash_enums.sql
-- Purpose: Prompt P4-2 (Part 1 — Enum additions in their own transaction).
--   Adds PENDING_CASH to payment_status_enum and COMMISSION_SETTLEMENT
--   to financial_entry_type_enum before 20261214000007 references them.

ALTER TYPE public.payment_status_enum ADD VALUE IF NOT EXISTS 'PENDING_CASH';
ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'COMMISSION_SETTLEMENT';
