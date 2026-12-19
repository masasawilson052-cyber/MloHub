# MloHub Monitoring & Alerting (Sentry)

## Sentry Projects
1. **mlohub-app** (`@sentry/react-native`): Customer app, Restaurant Portal, Partner Intake, and Admin Console (Web, iOS, Android).
   - `DSN`: Configured via `EXPO_PUBLIC_SENTRY_DSN` (public client key; never put `SENTRY_AUTH_TOKEN` in `EXPO_PUBLIC_*`).
   - `environment`: `EXPO_PUBLIC_APP_ENV` (`staging` or `production`).
   - `release`: Git commit SHA (`EXPO_PUBLIC_BUILD_COMMIT`).
   - `tracesSampleRate`: `1.0` on staging, `0.1` on production. Session replay is disabled.
   - PII scrubbing: `beforeSend` and `beforeBreadcrumb` run `utils/scrubPii.ts` (Tanzanian phones, emails, JWTs, Supabase keys, request bodies stripped); user context stores only SHA-256 hash of user ID.
2. **mlohub-edge** (Supabase Edge Functions): All 20 Edge Functions wrapped with `supabase/functions/_shared/observe.ts`.
   - `DSN`: Configured via Supabase Edge Function secret `SENTRY_DSN`.
   - Every response includes `x-request-id` and emits one structured JSON log `{fn, request_id, status, ms, error_code}`.

## Source Maps
- Web source maps are uploaded in `.github/workflows/db-replay.yml` (`web-build` job) using `@sentry/cli` when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT` secrets are configured, and skipped cleanly otherwise.
- Native iOS/Android source maps & dSYMs will be uploaded via EAS Build in Phase 9.

## Alert Destinations & Required Alert Rules
Alerts route to the on-call engineering email (`alerts@mlohub.co.tz` / Sentry project owners). Create these three rules in Sentry:
1. **New Production Issue → Email:** Trigger when a new issue is first seen in `environment:production` → send email immediately.
2. **Crash-Free Sessions < 99.8% (1 hour):** Trigger on `mlohub-app` (`environment:production`) when crash-free session rate drops below `99.8%` over a `1h` window → send email.
3. **Payment Functions Error Rate > 2% (15 minutes):** Trigger on `mlohub-edge` (`environment:production`, `fn` in `create-payment`, `payment-webhook`, `get-payment-status`, `process-merchant-payout`, `reconcile-payments`, `request-refund`) when 5xx / error rate exceeds `2%` over `15m` → send email.

## External Uptime Monitor URLs
Configure an external uptime monitor (1-minute interval, 2+ regions) against these three endpoints:
1. **Web Home:** `https://mlohub.co.tz/` (staging: `https://mlohub--staging.expo.app/`) — expect `HTTP 200`
2. **Database & RPC Clock (`get_server_time`):** `https://<project-ref>.supabase.co/rest/v1/rpc/get_server_time` (`POST` with `apikey` header) — expect `HTTP 200`
3. **Payment Webhook Health:** `https://<project-ref>.supabase.co/functions/v1/payment-webhook/health` (`GET`, no auth/secrets/DB writes) — expect `HTTP 200` `{"ok":true}`
