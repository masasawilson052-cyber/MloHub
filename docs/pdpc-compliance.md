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
