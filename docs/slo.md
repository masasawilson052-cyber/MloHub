# MloHub Service Level Objectives (SLOs)

All SLOs are measured over a rolling **30-day** window unless otherwise noted. Error budgets represent the maximum allowed failure/breach rate over 30 days.

## 1. Targets & Formulas

| SLO Key | Target (30d) | Error Budget | Measurement Source |
|---|---|---|---|
| `order_placement_success` | **>= 99.5%** | 0.5% | `analytics_events`: `order_created` vs `order_submit` (excluding client validation refusals such as `PRICE_CHANGED`, `ZONE_ORDERS_PAUSED`, `CASH_NOT_ELIGIBLE`, `DELIVERY_QUOTE_REQUIRED`, `PROMO_EXHAUSTED`) |
| `payment_confirmation_p95` | **<= 60 s** (p95) | 5% of webhooks > 60 s | `payments`: `confirmed_at - COALESCE(paid_at, created_at)` for `webhook_verified = TRUE` |
| `restaurant_acceptance_median` | **<= 3.0 min** (median, 11:00–15:00 EAT) | 50% > 3 min | `orders`: `accepted_at - created_at` for orders created between 11:00 and 15:00 `Africa/Dar_es_Salaam` |
| `push_delivery_p95` | **<= 30 s** (p95) | 5% > 30 s | `notification_deliveries` + `notification_event_outbox`: `last_attempt_at - outbox.created_at` for `PUSH` accepted by provider |
| `web_lcp_p75` | **<= 2.5 s** (p75) | 25% > 2.5 s | `analytics_events`: `web_vital` where `props->>'name' = 'LCP'` (reported in ms, converted to seconds) |
| `crash_free_sessions` | **>= 99.8%** | 0.2% | Sentry (`mlohub-app`) synced to `slo_external_metrics` |
| `edge_5xx_rate` | **<= 0.5%** | 0.5% | Sentry / `observe.ts` (`mlohub-edge`) synced to `slo_external_metrics` |

## 2. Burn-Rate Alerting

`check_slo_burn_alerts_job()` runs every **5 minutes** via `pg_cron`:
- **Fast Burn (Page):** 1-hour failure rate >= **14x** the 30-day allowed error budget rate (e.g., >= 7.0% order placement failures in 1 hour).
- **Slow Burn (Warn):** 6-hour failure rate >= **6x** the 30-day allowed error budget rate (e.g., >= 3.0% order placement failures over 6 hours).
- **Deduplication:** Staff alert `ADMIN_SLO_BURN` uses dedupe key `slo:<slo_key>:<YYYY-MM-DD-HH24 EAT>`, ensuring at most **1 alert per target per hour**.
