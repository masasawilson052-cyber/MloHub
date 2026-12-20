# MloHub Production Runbook

> **Safety Rule:** Never run staging or seed scripts against the production project ref (`scripts/guards/production-ref.txt`). Never deploy `staging-test-payment` to production.

## 1. Create a New Empty Production Project
1. Create a new Supabase project in the target region (closest to Tanzania / East Africa, e.g., `eu-central-1` or `af-south-1`), **Small** compute or larger (required for 7-day PITR).
2. Confirm the project ref matches `scripts/guards/production-ref.txt` and has **zero** migration history or demo data.

## 2. Apply All Migrations in Order (`psql ON_ERROR_STOP=1`)
Use the direct IPv4 session pooler URL (`PROD_DB_URL`) and apply every migration in lexicographical order (matching `scripts/run-sql-tests.sh` / CI `db-replay`):

```bash
for f in $(ls -1 supabase/migrations/*.sql | sort); do
  echo "Applying $f..."
  psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

## 3. Configure Vault Secrets & Runtime Settings
Set the following in Supabase Vault (`vault.secrets`) and Edge Function Secrets (`supabase secrets set --project-ref "$PROD_REF"`):
- `PROJECT_URL`: `https://<PROD_REF>.supabase.co`
- `NOTIFICATION_WORKER_SECRET`: 32+ byte random secret
- `ANALYTICS_USER_PEPPER`: 32+ byte random secret (distinct from staging)
- `PAYMENT_PROVIDER`: `CLICKPESA` or `SELCOM` (never `SANDBOX`)
- `FISCAL_PROVIDER`: live TRA/VFD provider (never `VFD_STUB`)
- `SMS_PROVIDER` / `SMS_API_KEY` (live Tanzanian SMS gateway, no `SMS_TEST_ALLOWLIST`)
- `SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_DSN` (with `tracesSampleRate = 0.1` in production)

Verify `platform_financial_settings` and `platform_operational_settings`:
- `payouts_paused_for_reconciliation = FALSE`
- `platform_promotions_paused = FALSE`
- `accept_timeout_minutes = 10`
- Real support contact (`phone`, `whatsapp`, `email`) configured in `platform_settings`.

## 4. Deploy Edge Functions (Excluding `staging-test-payment`)
Deploy every function under `supabase/functions/` **except** `_shared` and `staging-test-payment`:

```bash
for dir in supabase/functions/*/; do
  fn=$(basename "$dir")
  if [ "$fn" = "_shared" ] || [ "$fn" = "staging-test-payment" ]; then
    continue
  fi
  echo "Deploying $fn..."
  supabase functions deploy "$fn" --project-ref "$PROD_REF" --use-api
done
```
Confirm `payment-webhook` responds `200 OK` on `GET /functions/v1/payment-webhook/health`.

## 5. Verify Scheduled Cron Jobs
Run `SELECT public.ensure_mlohub_cron_jobs();` and compare `cron.job.jobname` against `public.mlohub_cron_job_definitions()` (22 jobs on P9-7/P10-1; 21/23 after P10-3).

## 6. Run Production Verification & Web Build
```bash
node scripts/verify-production.mjs "$PROD_DB_URL"
npm run production:build
```
`npm run production:build` runs `scripts/check-bundle-modules.mjs` and `scripts/check-production-bundle.mjs` to ensure zero `staging-test-payment`, `SANDBOX`, demo fixtures, or staging refs exist in `dist-production`.
