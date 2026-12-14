-- Migration: 20261214000003_p4_1_ledger_enums.sql
-- Purpose: Prompt P4-1 (Part 1 - Enum additions).
--   Adds RESTAURANT_RECEIVABLE account type and CASH_COMMISSION_DUE,
--   OPENING_BALANCE, CARRY_FORWARD entry types in their own transaction
--   before functions in 20261214000004 reference them.

ALTER TYPE public.financial_account_type_enum ADD VALUE IF NOT EXISTS 'RESTAURANT_RECEIVABLE';

ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'CASH_COMMISSION_DUE';
ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'OPENING_BALANCE';
ALTER TYPE public.financial_entry_type_enum ADD VALUE IF NOT EXISTS 'CARRY_FORWARD';
