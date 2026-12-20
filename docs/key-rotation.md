# MloHub Key Rotation Runbook

**Last Updated:** 2026-12-20

## 1. Rotation Procedures

### A. Supabase `SUPABASE_SERVICE_ROLE_KEY`
1. In Supabase Dashboard > Project Settings > API, generate/rotate the service role key (keep old key active during grace window if supported, or schedule a brief maintenance window).
2. Update `SUPABASE_SERVICE_ROLE_KEY` in GitHub Actions Secrets, EAS Secrets, and Edge Function secrets (`supabase secrets set SUPABASE_SERVICE_ROLE_KEY=...`).
3. Re-deploy Edge Functions and verify `admin-system-health` + `process-notification-outbox` return 200.

### B. Payment Gateway Keys (`SELCOM_API_KEY`, `SELCOM_API_SECRET`, `CLICKPESA_API_KEY`)
1. Request a secondary/new API key & secret from Selcom/ClickPesa portal (dual-key overlap).
2. Set the new secrets via `supabase secrets set SELCOM_API_KEY=... SELCOM_API_SECRET=...`.
3. Verify `create-payment`, `payment-webhook` signature verification, and `reconcile-payments`.
4. Revoke the old key at the provider portal.

### C. TRA VFD Supplier Key (`VFD_API_KEY`)
1. Issue a new VFD API token in the supplier portal.
2. Update `supabase secrets set VFD_API_KEY=...`.
3. Trigger `process-fiscal-receipts` on a test row and confirm `CONFIRMED` status.
4. Revoke the old VFD token.

### D. Vault Peppers (`ANALYTICS_USER_PEPPER`, `SMS_OTP_PEPPER`)
1. Update the secret in Supabase Vault (`SELECT vault.update_secret(...)` or Dashboard > Vault).
2. Note: Rotating `ANALYTICS_USER_PEPPER` changes future `user_hash` / `ip_hash` values (historical cohorts remain intact); rotating `SMS_OTP_PEPPER` invalidates any in-flight 5-minute OTP challenges (run during low traffic at 03:00 EAT).

## 2. Staging Rehearsal Log

| Date | Environment | Keys Rotated | Outcome | Notes |
|---|---|---|---|---|
| Pending | Staging (`kjyclojgzeepxksjyzuq`) | `VFD_API_KEY`, `SELCOM_API_SECRET`, `ANALYTICS_USER_PEPPER` | Pending Dashboard/CLI secret rehearsal | Run after P10-4 merge |
