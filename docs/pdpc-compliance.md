# PDPC Compliance Notes (Personal Data Protection Act, Tanzania)

## 1. Admin Internal Notes (`public.admin_internal_notes`)
- `admin_internal_notes` are attached to identified customers (`CUSTOMER`) and restaurant accounts (`RESTAURANT`) and **constitute personal data under the Tanzania Personal Data Protection Act (PDPC)**.
- Staff policy:
  - Notes must be **factual, objective, and strictly related to support, safety, or compliance**. Speculation, personal opinions, or sensitive non-service attributes are prohibited.
  - Notes are **never exposed** to customers or restaurant members (enforced by RLS: `support.view` for SELECT, `support.reply` for INSERT).
  - Include `admin_internal_notes` in PDPC data-subject access, correction, and retention reviews.

## 2. PII Reveal & Document Access Auditing
- Customer 360 masks `phone` and `email` by default; full values require `pii.reveal` permission, AAL2, and a written reason, logged to `audit_logs` (`REVEAL_CUSTOMER_360_PII`).
- Restaurant 360 returns document statuses only; viewing underlying files requires `restaurants.approve` or `pii.reveal`, issues a 5-minute signed URL, and logs `VIEW_RESTAURANT_DOCUMENT` to `audit_logs`.

## 3. Usage Analytics & Crash Reports (P8-2 / P8-3)
- **Crash Reports (Sentry):** Before any error or breadcrumb leaves the app or Edge Functions, `utils/scrubPii.ts` / `scrubEdgePii` strips Tanzanian phone numbers, emails, JWTs, Supabase keys, and request bodies. User context is a one-way SHA-256 hash (`setMonitoringUser`), never a name, email, or phone.
- **Usage Analytics (`analytics_events`):** Events contain anonymized `session_id`, `device_hash`, and server-computed `user_hash` (SHA-256 of `auth.uid()` with a Vault pepper). Disallowed property keys are dropped on ingest, strings are scrubbed and capped at 80 characters (40 for search queries), and raw events are purged after 180 days while daily aggregates are retained.
- **User Opt-Out:** Customers can disable usage analytics anytime under **Settings → Privacy** (`Share usage data to improve MloHub`); when off, zero events are queued or sent.
- **Open Question for Data-Protection Adviser:** Usage analytics currently defaults to **ON** (opt-out) with anonymized/peppered hashes and PII scrubbing. Confirm with the Tanzania PDPC data-protection adviser whether opt-out is acceptable under PDPC for anonymized product telemetry or whether explicit opt-in at sign-up is required before full public launch.
