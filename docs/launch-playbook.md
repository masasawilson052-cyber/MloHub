# MloHub Launch Playbook (P10-8)

## 1. On-Call Rota (Two People Per Shift)
- **Primary On-Call (Engineering / Infra):** Monitors Sentry, `admin-system-health`, Edge Functions, and Postgres/pg_cron health.
- **Secondary On-Call (Operations / Support Lead):** Monitors order acceptance, restaurant heartbeats, payout holds, and support backlog (5-minute first-response SLA during open hours).
- **Shift Handover:** 07:00 EAT and 19:00 EAT daily in `#launch-ops` with active incidents, open support cases, and zone status.

## 2. Escalation Matrix
| Severity | Trigger | First Response | Escalation |
|---|---|---|---|
| **SEV-1** | Payment webhook failures > 5% for 5 min, checkout 5xx, or DB outage | 5 min | Page Primary + Secondary + Founder; enable `maintenance_mode` or pause affected payment method |
| **SEV-2** | Outbox backlog > 2 min, push delivery drop, or single zone outage | 15 min | Pause affected `launch_zones` or restaurant branch; post incident banner |
| **SEV-3** | Non-blocking UI bug or single merchant onboarding delay | 1 hour | Log ticket and schedule OTA / next release |

## 3. 72-Hour Launch Watch Checklist
Check every 2 hours during open hours (07:00–23:00 EAT):
- [ ] **Orders:** Orders/hour per open `launch_zones` area vs baseline.
- [ ] **Payment Success:** Mobile money confirmation rate >= 95% and p95 confirmation <= 60s.
- [ ] **Acceptance:** Restaurant acceptance rate > 85% and median accept time <= 3 min.
- [ ] **On-Time:** 30-day & daily prep-time on-time score >= 85%.
- [ ] **Refunds:** Refund rate < 3% of paid orders; zero stuck `PROCESSING` payouts.
- [ ] **Support Backlog:** First response <= 5 minutes using the 15 bilingual support macros.
- [ ] **SLO Burn:** `admin-system-health` SLO burn rate within 30-day error budget.

## 4. Rollback Steps
1. **OTA Rollback (App JS regression):**
   ```bash
   eas update:rollback --branch production --platform android
   ```
2. **Feature Flags Off:** Disable affected feature flag in `platform_feature_flags` via Admin Console (`ops.manage`, AAL2).
3. **Pause Promotions:** Toggle `platform_promotions_paused = TRUE` in `platform_financial_settings` if promo spend or reconciliation anomalies appear.
4. **Close Launch Zone:** Call `admin_set_launch_zone_secure(zone_name, FALSE)` if delivery capacity or kitchen supply collapses in a zone.

## 5. Google Play Production Staged Rollout
- **Stage 1 (10%):** Release to 10% of production users. Hold for 24 hours; gate: **Crash-free sessions > 99.5%** in Sentry across both Customer and Partner apps.
- **Stage 2 (50%):** Expand to 50% if crash-free > 99.5%, payment success >= 95%, and zero SEV-1/SEV-2 incidents. Hold 24 hours.
- **Stage 3 (100%):** Full rollout once all 72-hour watch metrics remain green.
