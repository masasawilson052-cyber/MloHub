# MloHub Production Release Runbook (With Per-Step Rollbacks)

> **Golden Rule**: Never run unverified SQL, seed scripts, or test-payment functions against production (`rrebkpeumvqffuwtqvje`). Every migration and edge function must pass on a staging clone of production first.

---

## Step A — Upgrade Production to Supabase Pro & Take Full Backup
1. Confirm production Supabase project (`rrebkpeumvqffuwtqvje`) is on **Supabase Pro** (enables daily automated backups, Point-in-Time Recovery, and disables free-tier project auto-pausing).
2. In Supabase Dashboard → **Database → Backups**, trigger a manual backup snapshot and verify completion timestamp.
3. Download a local logical dump before touching anything:
   ```bash
   pg_dump "$PROD_DB_URL" --format=custom --no-owner --no-privileges -f "mlohub_prod_pre_release_$(date +%Y%m%d_%H%M).dump"
   ```
   Verify dump size > 0 bytes and store encrypted offline.
- **Rollback**: If backup or `pg_dump` fails, **STOP immediately**. Do not proceed without a verified downloadable backup.

---

## Step B — Rehearse on Staging Clone of Production
1. Restore the production dump into the separate staging project (`mlohub-staging`) using `pg_restore`.
2. Link staging and apply all pending migrations:
   ```powershell
   .\scripts\deploy-staging.ps1 -StagingRef "<staging-project-ref>"
   ```
3. Run the full automated verification suite against staging:
   ```bash
   npx tsx scripts/env-check.ts
   npx tsx scripts/test-rls-matrix.ts
   npx tsx scripts/test-secrets-scan.ts dist-staging
   npx tsx scripts/test-reliability.ts
   npx tsx scripts/test-pwa-web-push.ts
   npx tsx scripts/demo-preflight.ts
   ```
4. Confirm **Supabase Security Advisor = 0 errors** and **Performance Advisor = 0 unindexed FKs** on staging.
- **Rollback**: If any migration or test fails on staging, fix the migration in Git, re-restore staging from the dump, and repeat Step B until 100% green. Production remains untouched.

---

## Step C — Production Database, Edge Functions, Secrets & Crons
1. Enable maintenance window briefly via Admin Switches (`MAINTENANCE_MODE = true`, reason: `"Scheduled production release"`).
2. Link CLI explicitly to production (`supabase link --project-ref rrebkpeumvqffuwtqvje`) and push migrations in strict chronological order:
   ```bash
   supabase db push
   ```
3. Deploy every Edge Function (`create-payment`, `selcom-webhook`, `reconcile-payments`, `process-notification-outbox`, `send-otp`, `verify-otp`, `admin-system-health`, `execute-merchant-payout`, `menu-from-photo`). **Do NOT enable `staging-test-payment` on production** (it also hard-refuses with HTTP 403 when `APP_ENV=production`).
4. Set production Supabase Secrets (never in `EXPO_PUBLIC_` or Git):
   - `APP_ENV=production`
   - `ALLOWED_ORIGINS=https://mlohub.expo.app`
   - `SELCOM_API_KEY`, `SELCOM_API_SECRET`, `SELCOM_VENDOR_ID`, `SELCOM_BASE_URL`
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT="mailto:support@mlohub.co.tz"`
   - `NOTIFICATION_WORKER_SECRET`, `PAYOUT_WORKER_SECRET`
   - Configure matching **uppercase** Vault entries in SQL Editor (`vault.create_secret` / `vault.update_secret`):
     - `PROJECT_URL` = `https://rrebkpeumvqffuwtqvje.supabase.co`
     - `NOTIFICATION_WORKER_SECRET` = `<exact same value as NOTIFICATION_WORKER_SECRET Edge Function secret>`
5. Verify extensions `pg_cron` and `pg_net` are enabled, call `SELECT public.ensure_mlohub_cron_jobs();` as `service_role`, and confirm **Scheduled jobs: 10 of 10** in `cron.job`:
   - `auto-cancel-unaccepted-orders` (every minute)
   - `expire-branch-busy-modes` (every minute)
   - `process-notification-outbox` (every minute — uses `pg_net` + Vault `PROJECT_URL` & `NOTIFICATION_WORKER_SECRET`)
   - `mlohub-daily-owner-summary` (21:00 EAT / `0 18 * * *` UTC)
   - `mlohub-new-restaurant-milestones` (09:00 EAT / `0 6 * * *` UTC)
   - `mlohub_daily_money_reconciliation_0600_eat` (06:00 EAT / `0 3 * * *` UTC)
   - `mlohub_daily_merchant_settlements_0700_eat` (07:00 EAT / `0 4 * * *` UTC)
   - `mlohub_nightly_restaurant_health` (03:30 EAT / `30 0 * * *` UTC)
   - `mlohub_nightly_data_retention` (02:30 EAT / `30 23 * * *` UTC)
   - `mlohub_cron_history_cleanup` (03:15 EAT / `15 0 * * *` UTC — prunes `cron.job_run_details` > 14 days)
6. **Mandatory Pre-Go-Live Gates** (must all pass before lifting maintenance mode):
   - **Scheduled jobs**: Admin System Health shows **Scheduled jobs: 10 of 10** (0 `NOT_SCHEDULED`).
   - **Outbox HTTP**: `outbox_http.last_status_code = 200` (never 401 — verify Vault & function `NOTIFICATION_WORKER_SECRET` match).
   - **CORS Check**: `OPTIONS https://rrebkpeumvqffuwtqvje.supabase.co/functions/v1/send-otp` with `Origin: https://mlohub.expo.app` echoes `Access-Control-Allow-Origin: https://mlohub.expo.app`, and `Origin: http://localhost:8081` is refused.
   - **Live Connection Check**: Restaurant portal header shows **Live** within 5 seconds, survives a 10-minute background tab, and recovers cleanly from a 30-second offline drop.
- **Rollback**: Keep `MAINTENANCE_MODE = true`. If schema migration corrupts state, restore the Step A Supabase Pro PITR / `pg_dump` backup. If an Edge Function regresses, redeploy the previous Git tag commit (`git checkout <prev-tag> && supabase functions deploy <name>`).

---

## Step D — Safe Initial Feature Flags & Payout Caps
Before turning off maintenance mode:
1. Keep external/costly flags **OFF** initially:
   - `SMS_ORDER_UPDATES_ENABLED=false` (Web Push + In-App active first; turn SMS on only after TCRA sender ID approval)
   - `MENU_IMPORT_ENABLED=false` (turn on only after AI key & spend alerts are verified)
2. Set conservative initial payout limits via Admin Settings (AAL2):
   - `max_single_payout_tzs = 200000` (TZS 200,000)
   - `max_daily_payout_tzs = 500000` (TZS 500,000)
   (Raise to TZS 2,000,000 / TZS 10,000,000 only after 14 clean settlement cycles.)
3. Deploy the production web build (`npm run production:check && npm run production:build`) and disable `MAINTENANCE_MODE`.
- **Rollback**: Flip `ORDERS_PAUSED = true` or `MAINTENANCE_MODE = true` from Admin Switches (takes effect within 30 seconds, audited).

---

## Step E — Live Production Smoke Test (Real Shillings, Team Accounts)
1. **Real Order & Refund Test**: Place one real **TZS 1,000** order from a team customer phone to a team test restaurant, pay via live M-Pesa/Mixx, verify the kitchen PWA tablet rings and accepts, then cancel/refund via Admin and verify the refund timeline reaches **Confirmed by provider** and the money lands back on the team phone.
2. **Four-Eyes Payout Test**: Prepare one tiny settlement payout (e.g. TZS 1,000) to a verified team payout number:
   - Admin 1 approves (TOTP AAL2).
   - Confirm Admin 1 is refused if clicking Release.
   - Admin 2 releases (TOTP AAL2) and confirms receipt + ledger balance `0` diff.
- **Rollback**: If live payment webhook or payout fails, immediately pause orders (`ORDERS_PAUSED = true`), inspect `payment_events` & Edge Function logs, and run `reconcile-payments` before reopening.

---

## Step F — 72-Hour Launch Watch & On-Call Rotation
Monitor continuously for 72 hours after opening to pilot restaurants:
- **Live Ops Board**: Zero unacknowledged red problems > 5 minutes.
- **System Health**: All 8 crons **GREEN**, `client_errors_24h_total` triaged, payment 30m error rate < 5%, outbox dead-letter = 0.
- **06:00 EAT Daily Money Check**: `get_admin_daily_reconciliation` shows **OK (0 TZS diff)** across all 4 checks every morning.
- **On-Call Roster**:
  - Primary Technical On-Call: Lead Engineer / Founder (response < 15 min)
  - Operations & Merchant Desk: Operations Lead (response < 15 min, 07:00–23:00 EAT)
  - Escalation / Breach Decisions: Founder + DPO (see `docs/incident-response.md`)
- **Rollback**: If unreconciled ledger discrepancy > 0 TZS, payment failure rate > 20% for 10 min, or any security anomaly occurs, immediately pause affected payment method or global orders via Admin Switches and follow `docs/incident-response.md`.

---

## Step G — External Launch Go / No-Go Checklist (Non-Code Blockers)

| # | External Requirement | Owner | Required Before Public Launch? | Status |
|---|---|---|---|---|
| 1 | **PDPC Data Controller Registration** (Tanzania PDPA 2022, enforced since 9 Apr 2026) | Founder / Legal Lead | **YES (Mandatory — Blocker)** | Pending operator filing |
| 2 | **PDPC Cross-Border Data Transfer Permit** (for Supabase/cloud processing outside TZ) | Founder / Legal Lead | **YES (Mandatory — Blocker)** | Pending operator filing |
| 3 | **Legal Sign-Off on Holding Restaurant Funds** (Bank of Tanzania / Selcom split settlement compliance) | Founder + Tanzanian Advocate | **YES (Mandatory — Blocker)** | Pending advocate opinion |
| 4 | **Advocate Review of Privacy Policy & Terms** (`constants/legalDocs.ts` draft v1) | Tanzanian Advocate | **YES (Mandatory — Blocker)** | Draft in app |
| 5 | **TCRA-Approved SMS Sender ID** (e.g., `MLOHUB`) + SMS gateway live balance | Operations Lead | Optional for PWA pilot; required before enabling `SMS_ORDER_UPDATES_ENABLED` | Pending TCRA approval |
| 6 | **Official Support WhatsApp & Phone Number** (entered in Admin → Settings → Support Policy) | Operations Lead | Recommended (in-app ticket form works as fallback when blank) | Pending SIM setup |
| 7 | **Selcom Live Payout Recipient Name Lookup Check** (confirm API returns registered wallet name or enforce manual admin review) | Engineering + Selcom AM | **YES (Mandatory before raising payout caps)** | Pending Selcom live onboarding |
| 8 | **Firebase + EAS Production Android Build** (Play Store listing for native app; PWA works immediately on Android Chrome today) | Engineering Lead | Post-PWA pilot milestone | Planned |
