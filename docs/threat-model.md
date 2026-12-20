# MloHub Threat Model

**Scope:** MloHub Customer App, MloHub Partner App, Admin Portal, Supabase Edge Functions, PostgreSQL (RLS + SECURITY DEFINER RPCs).  
**Last Updated:** 2026-12-20

---

## 1. Assets
- Customer & staff PII (`profiles`, `customer_saved_addresses`, `orders`, `otp_challenges`)
- Financial ledger, settlements, payouts, and payout destinations (`financial_ledger_entries`, `merchant_payouts`, `merchant_payout_destination_secrets`)
- Payment & fiscal credentials (`SELCOM_API_SECRET`, `VFD_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, Vault peppers)
- Restaurant operational state (`restaurants`, `menu_items`, `promotions`)

## 2. Entry Points
- Public web & mobile apps (`app/(tabs)`, `app/restaurant-portal`, `app/admin`, `app/account/delete`)
- Supabase Edge Functions (`send-otp`, `verify-otp`, `create-payment`, `payment-webhook`, `request-refund`, `payment-methods`, `create-payout-destination`, `process-merchant-payout`, `reconcile-payments`, `process-fiscal-receipts`)
- PostgreSQL RPCs & RLS policies (`authenticated`, `anon`, `service_role`)

## 3. Top 10 Risks, Controls & Tests

| # | Risk | Control | Automated Test |
|---|---|---|---|
| 1 | **OTP pumping** | `send-otp` enforces per-IP + per-phone rate limits, Tanzanian `+255` validation, and Cloudflare Turnstile on web | `tests/p104Security.test.ts` (Turnstile reject), `tests/smsOtp.test.ts` |
| 2 | **Refund abuse** | `request-refund` enforces 5/user/day and 3/order rate limits (`429 REFUND_*_LIMIT_EXCEEDED`) + `request_refund_admin_secure` RBAC & cap checks | `tests/p104Security.test.ts` (blocks 6th refund) |
| 3 | **Promo abuse** | Server-side `_price_order_internal` + `p_expected_total_tzs` (`409 PRICE_CHANGED`), per-customer limits, non-transferable vouchers, daily platform cap | `supabase/tests/p71_*`, `p74_*`, `p76_*` |
| 4 | **Webhook forgery** | `payment-webhook` enforces `isWebhookIpAllowed` (`403 WEBHOOK_IP_NOT_ALLOWED`) + HMAC signature verification (`401 INVALID_WEBHOOK_SIGNATURE`) | `tests/p102LiveMoney.test.ts`, `tests/paymentSecurityClosure.test.ts` |
| 5 | **Payout redirection** | Owner OTP + recent sign-in + Selcom name lookup (`409 PAYOUT_NAME_MISMATCH`) + 24h cooling period + maker-checker 4-eyes in `execute_merchant_payout_rpc` | `supabase/tests/p102_live_money.sql`, `tests/p102LiveMoney.test.ts` |
| 6 | **Staff account takeover** | TOTP MFA (`aal2`) enforced for Admin and Restaurant `OWNER` on web (`WebStaffMfaGate`, `require_admin_permission_aal2`) | `scripts/test-rls-matrix.ts`, `supabase/tests/p51_*` |
| 7 | **Data export abuse** | `export_my_data_secure()` strictly scoped to `auth.uid()`, excludes card secrets, rate-limited to 1/24h (`429 EXPORT_RATE_LIMITED`) | `supabase/tests/p103_legal_consent_export_retention.sql` |
| 8 | **RLS bypass via SECURITY DEFINER** | Every `SECURITY DEFINER` function requires `SET search_path` + auth/role check; enforced by `scripts/audit-security-definer.mjs` & `scripts/check-definer-guards.sql` in CI | `tests/p104Security.test.ts` (planted bad function), CI `audit-security-definer` |
| 9 | **Secret leak** | Server secrets never prefixed `EXPO_PUBLIC_`; `check-production-bundle.mjs` fails prod builds containing staging refs, `SANDBOX`, or `staging-test-payment` | `tests/p101VerifyProduction.test.ts` |
| 10 | **DoS / endpoint flooding** | Rate limits on `send-otp`, `verify-otp`, `create-payment`, `quote-delivery`, `request-refund`, and `payment-methods` (`60/user/hour`) | `tests/p104Security.test.ts` |

## 4. Outside Penetration Test (Staging)
- **Scope:** Payments (`create-payment`, `payment-webhook`, `request-refund`), Auth (`send-otp`, `verify-otp`, TOTP MFA), and PostgreSQL RLS / `SECURITY DEFINER` RPCs on staging (`kjyclojgzeepxksjyzuq`).
- **Status:** `BOOKING_PENDING` — External pentest booking and staging findings will be recorded in the table below once completed.

| Date | Assessor | Area | Severity | Finding | Remediation Commit |
|---|---|---|---|---|---|
| Pending | External Assessor | Payments, Auth, RLS (Staging) | — | Scheduled post-P10-4 deployment | — |
