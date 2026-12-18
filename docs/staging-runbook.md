# MloHub Staging Runbook (`mlohub-staging`)

> **Golden Rule**: Staging (`kjyclojgzeepxksjyzuq` / `https://mlohub--staging.expo.app`) is completely isolated from production (`rrebkpeumvqffuwtqvje` / `https://mlohub.expo.app`). Never run `npm run deploy:prod` or `eas deploy --prod` when deploying staging.

---

## One-Time Setup on `mlohub-staging` (`kjyclojgzeepxksjyzuq`)

### 1. Local `.env.staging` (gitignored)
Ensure `.env.staging` exists at the repository root and is gitignored (`git check-ignore .env.staging`). Never put `SERVICE_ROLE`, `SECRET`, or `PASSWORD` in any `EXPO_PUBLIC_*` variable.

Before running `npm run deploy:staging`, temporarily move aside any `.env.local`, `.env.production`, or `.env.production.local` files (Expo automatically loads those during `npx expo export` and ignores `.env.staging`).

### 2. Supabase Vault Secrets (SQL Editor on `mlohub-staging`)
The `process-notification-outbox` scheduled job reads **uppercase** Vault secret names `PROJECT_URL` and `NOTIFICATION_WORKER_SECRET` via `pg_net`.

Run in the `mlohub-staging` SQL Editor:
```sql
SELECT vault.create_secret('https://kjyclojgzeepxksjyzuq.supabase.co', 'PROJECT_URL');
SELECT vault.create_secret('<same value as the NOTIFICATION_WORKER_SECRET function secret>', 'NOTIFICATION_WORKER_SECRET');
```

If an entry already exists, update it by id with `vault.update_secret`:
```sql
SELECT vault.update_secret(id, '<new-value>', name)
FROM vault.secrets
WHERE name = 'NOTIFICATION_WORKER_SECRET';
```

If the current secret value is unknown, generate a new random secret in your own terminal and set it in **both** Edge Function secrets and Vault:
```powershell
# Generate random 48-char hex secret locally (never paste into chat or Git)
$secret = node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))"
supabase secrets set --project-ref kjyclojgzeepxksjyzuq "NOTIFICATION_WORKER_SECRET=$secret"
# Then store the exact same value in Vault under name 'NOTIFICATION_WORKER_SECRET'
```

Verify both names exist (without decrypting values):
```sql
SELECT name FROM vault.secrets WHERE name IN ('PROJECT_URL', 'NOTIFICATION_WORKER_SECRET');
```

### 3. Edge Function `ALLOWED_ORIGINS` Secret
Run in your own terminal:
```powershell
supabase secrets set --project-ref kjyclojgzeepxksjyzuq ALLOWED_ORIGINS="https://mlohub--staging.expo.app"
```
(Production will later use `ALLOWED_ORIGINS="https://mlohub.expo.app"`.)

### 4. Realtime Settings & Publication Check
In Supabase Dashboard → **Database → Replication / Realtime**:
- Confirm Realtime is enabled and public `postgres_changes` channels are permitted.
- Verify the publication includes all required tables:
```sql
SELECT tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
```
Required tables: `branch_menu_items`, `custom_meal_invitations`, `menu_items`, `notifications`, `orders`, `payments`, `reservations`.

---

## Deploying Staging (One Command)

Preview planned steps without making changes:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-staging-all.ps1 -DryRun
```

Run the full staging deploy (Supabase migrations + all Edge Functions + `ensure_mlohub_cron_jobs` + web build/scan + EAS `--alias staging` + HTTP 200 & CORS smoke tests):
```powershell
npm run deploy:staging
```

After deploy, confirm in Admin → **System Health**:
- `Scheduled jobs: 10 of 10`
- `pg_cron`, `pg_net`, `Vault: PROJECT_URL`, `Vault: NOTIFICATION_WORKER_SECRET` all **OK**
- Outbox last HTTP status is **HTTP 200** (HTTP 401 means `NOTIFICATION_WORKER_SECRET` in Vault differs from the Edge Function secret).

## Incident Note: 2026-12-17 Load-Test Promo Ledger Leftover (TZS 7,000)

During the initial P7-5 staging load test run (`2026-12-17`), 7 orders were captured into immutable `financial_ledger_entries` (`7,000 TZS` total promo entries) before the test script aborted and deleted the corresponding `promotion_redemptions` / `promotions` rows. Because `financial_ledger_entries` is append-only (immutable) and `run_daily_promo_reconciliation_job()` reconciles `2026-12-17` again on `2026-12-18` at `06:15 EAT`, that run may set `platform_promotions_paused = TRUE`. After `06:15 EAT` on `2026-12-18`, unpause `platform_financial_settings.platform_promotions_paused = FALSE` with reason `"staging load-test leftovers on 2026-12-17"`.
