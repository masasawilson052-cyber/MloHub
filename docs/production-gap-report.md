# MloHub Production Database & Edge Function Gap Report

**Audit Date:** 2026-11-25  
**Target Environment:** Production (`https://rrebkpeumvqffuwtqvje.supabase.co`)  
**Audit Scope:** Read-Only Schema & Edge Function Deployment Verification  
**Repository Branch:** `main`  

---

## Executive Summary

A comprehensive, read-only audit of the production Supabase project (`rrebkpeumvqffuwtqvje`) was conducted to evaluate schema parity against the repository's migrations (`supabase/migrations/`) and Edge Functions (`supabase/functions/`).

1. **Schema Migration Status:** Production has applied migrations up to `20260921000005_workflow_handoffs.sql`. Exactly **35 migrations** in `supabase/migrations/` (from `20260921000006` to `20261123000001`) have **NOT** been applied to production.
2. **Edge Function Status:** All **13 Edge Functions** present in the repository return HTTP 404 (`NOT_FOUND`), indicating that no Edge Functions are currently deployed on the production project ref.

---

## Part 1: Migrations NOT Recorded / Applied on Production

The following 35 migration files exist in `supabase/migrations/` in chronological order but have not been executed or recorded on production:

| # | Migration File | Description / Purpose |
|---|----------------|-----------------------|
| 1 | `20260921000006_custom_meal_privacy_and_direct_write_guards.sql` | Establishes private custom meal delivery details table and direct write guard triggers. |
| 2 | `20260921000007_transaction_integrity_hardening.sql` | Adds platform announcements table and order financial transaction integrity constraints. |
| 3 | `20260921000008_gap_closure.sql` | Adds restaurant staff invitation workflows, token management, and audit integrity. |
| 4 | `20260921000009_notification_invitation_closure.sql` | Hardens notification retry policies and staff invitation expiration triggers. |
| 5 | `20260921000010_order_role_and_notification_retry_closure.sql` | Resolves order member permission roles and notification dispatch backoff logic. |
| 6 | `20260921000011_admin_restaurant_deletion.sql` | Adds administrative cascade deletion RPCs and audit logging for decommissioned restaurants. |
| 7 | `20260923000001_admin_platform_settings_and_audit.sql` | Implements platform_financial_settings, fee configuration, and immutable admin_audit_logs. |
| 8 | `20260923000002_admin_announcements_and_intelligence.sql` | Adds admin_system_announcements, broadcast channels, and analytics aggregation views. |
| 9 | `20260923000003_admin_governance_operations.sql` | Establishes administrative restaurant suspension, verification workflows, and operator audit RPCs. |
| 10 | `20260923000004_admin_final_truth_security_closure.sql` | Revokes direct table modifications for admin settings and establishes security definer gateways. |
| 11 | `20260923000005_customer_marketplace_truth_closure.sql` | Authoritative customer discovery filters, dietary preferences, and verified badge filters. |
| 12 | `20260924000001_payment_order_runtime_truth_closure.sql` | Harmonizes order state transitions (transition_restaurant_order) and fee snapshot locking. |
| 13 | `20260924000002_customer_location_search_runtime_closure.sql` | Implements customer location search, geo-distance caching, and delivery zone validation. |
| 14 | `20260924000003_customer_commerce_profile_closure.sql` | Adds customer_addresses, structured custom meal request RPCs, and commerce profile views. |
| 15 | `20260927000100_route_delivery_quotes.sql` | Establishes delivery_quotes, branch_delivery_pricing, and distance-based fee computation. |
| 16 | `20260927000200_security_aal2_ratelimits.sql` | Introduces api_rate_limits, security_events, and AAL2 step-up authentication checks. |
| 17 | `20260927000300_atomic_rate_limits.sql` | Adds atomic rate limit checking RPCs to prevent concurrency bypasses. |
| 18 | `20260927000400_admin_aal2_complete_hardening.sql` | Enforces AAL2 MFA requirement across all sensitive administrative RPCs. |
| 19 | `20260928000100_restaurant_two_gate_lifecycle.sql` | Implements two-gate restaurant onboarding (document verification and physical inspection). |
| 20 | `20260928000200_restaurant_operations_and_modifiers.sql` | Adds menu item modifier groups, options, and operational pause controls. |
| 21 | `20260928000300_restaurant_finance_payouts_and_analytics.sql` | Adds restaurant_payout_destinations, payout_batches, and merchant payout management. |
| 22 | `20260928000500_final_restaurant_closure.sql` | Closes restaurant operational lifecycle transitions and staff permission audits. |
| 23 | `20260928000600_restaurant_authority_verification_closure.sql` | Enforces strict restaurant ownership verification before menu or branch edits. |
| 24 | `20260928000700_restaurant_final_runtime_closure.sql` | Adds runtime validation for restaurant operational status and kitchen queue capacities. |
| 25 | `20260929000100_admin_financial_governance_closure.sql` | Closes financial ledger reconciliations, payout audit locks, and fee rule governance. |
| 26 | `20260929000200_admin_operations_experience_closure.sql` | Implements admin dashboard operations views, incident response queues, and system flags. |
| 27 | `20261030000001_supabase_october_data_api_grants.sql` | Updates PostgreSQL role grants and RLS compatibility for Supabase Data API changes. |
| 28 | `20261115000001_add_crdb_nmb_payment_methods.sql` | Adds CRDB and NMB direct banking payment method enum values and validation. |
| 29 | `20261121000001_card_image_urls.sql` | Adds storage URL derivation and card image fields for menu items and discovery. |
| 30 | `20261121000002_discovery_photo_card_url.sql` | Adds photo card image URL fields to search_food_discovery and restaurant listing RPCs. |
| 31 | `20261121000003_database_fee_engine.sql` | Establishes dynamic fee rules engine, service fee clamping (TZS 200 min, TZS 500 max), and zero-fee non-delivery. |
| 32 | `20261121000004_fee_engine_fixes.sql` | Fixes item snapshot extraction in create_order_secure and aligns platform fee rounding. |
| 33 | `20261122000001_payment_safety_duplicate_prevention.sql` | Adds duplicate payment prevention, payment_review_cases table, duplicate_of_payment_id column, and multi-provider validation. |
| 34 | `20261122000002_restaurant_order_snapshots_read.sql` | Permits restaurant owners and staff to read order_financial_snapshots for their orders. |
| 35 | `20261123000001_lockdown_direct_order_reservation_writes.sql` | Drops insecure direct client INSERT/UPDATE policies on orders and reservations, adds immutability triggers, and restricts merchant_fee_policies to admins and authorized restaurant owners. |

---

## Part 2: Edge Function Status (Repository vs. Production)

Probed production via HTTPS POST requests to `https://rrebkpeumvqffuwtqvje.supabase.co/functions/v1/<fn>`.

| Edge Function Name | Status in Repository | Status on Production | HTTP Status Code | Notes |
|--------------------|----------------------|----------------------|------------------|-------|
| `admin-system-health` | Present (`supabase/functions/admin-system-health`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `create-payment` | Present (`supabase/functions/create-payment`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `create-payout-destination` | Present (`supabase/functions/create-payout-destination`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `get-payment-status` | Present (`supabase/functions/get-payment-status`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `payment-methods` | Present (`supabase/functions/payment-methods`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `payment-webhook` | Present (`supabase/functions/payment-webhook`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `process-merchant-payout` | Present (`supabase/functions/process-merchant-payout`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `process-notification-outbox` | Present (`supabase/functions/process-notification-outbox`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `quote-delivery` | Present (`supabase/functions/quote-delivery`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `reconcile-payments` | Present (`supabase/functions/reconcile-payments`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `request-refund` | Present (`supabase/functions/request-refund`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `send-otp` | Present (`supabase/functions/send-otp`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |
| `verify-otp` | Present (`supabase/functions/verify-otp`) | Not Deployed | 404 NOT_FOUND | Unreachable / unrouted |

---

## Conclusion & Recommendations

1. **Production Schema:** The production database is frozen at the 2026-09-21 baseline. None of the financial protections, route delivery quotes, rate limiters, payment duplicate defenses, or lockdown triggers have been applied to production.
2. **Edge Functions:** Any client attempting to call Supabase Edge Functions on production will receive 404 responses. In the pilot and local demo, functionality operates through PostgreSQL RPCs and client repositories.
3. **Rollout Requirement:** When production cutover is scheduled, migrations must be applied sequentially from `20260921000006` through `20261123000001`, and all 13 Edge Functions deployed via `supabase functions deploy`.
