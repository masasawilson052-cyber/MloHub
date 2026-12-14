-- Migration: 20261214000012_p4_4_reconcile_enum.sql
-- Purpose: Prompt P4-4 (Part 1 — Enum addition in its own transaction).
--   Adds IGNORED_UNRELATED to public.reconciliation_result_enum so unrelated
--   bank/provider statement lines (bank fees, unrelated transfers) never pause payouts.

ALTER TYPE public.reconciliation_result_enum ADD VALUE IF NOT EXISTS 'IGNORED_UNRELATED';
