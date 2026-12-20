# Google Play Data Safety Answers (MloHub & MloHub Partner)

Aligned with [docs/pdpc-compliance.md](./pdpc-compliance.md) and `app/legal/privacy.tsx`.
Items marked **[CONFIRM]** should be verified against your final Play Console account settings before submission.

## Security Practices
- **Is all user data collected by your app encrypted in transit?** Yes (HTTPS / TLS 1.2+ for Supabase, Edge Functions, and payment gateways).
- **Do you provide a way for users to request that their data is deleted?** Yes — both in-app (`Profile > Privacy & Security > Delete My Account`) and via our public web route `https://mlohub.expo.app/account/delete` (`[CONFIRM]` final production domain).

## Data Types

| Data Type | Collected? | Shared with 3rd Parties? | Purpose | Required or Optional? | Encrypted in Transit? | Deletable? |
| --- | --- | --- | --- | --- | --- | --- |
| **Name** | Yes | Yes (restaurant / rider for order handoff) | App functionality, order fulfillment | Required | Yes | Yes (anonymised via `delete_my_account_secure`) |
| **Phone number** | Yes | Yes (SMS provider for OTP/order updates; masked for riders) | Account management, OTP, order alerts | Required | Yes | Yes |
| **Email address** | Yes (optional for phone-OTP customers; required for partners) | No | Account management, receipts, support | Optional (customer) / Required (partner) | Yes | Yes |
| **Approximate & Precise location** | Yes (while app is in use only; no background location) | Yes (Google Maps / delivery quote calculation) | Delivery pin, distance fee, restaurant discovery | Optional (can enter address manually) | Yes | Yes |
| **Payment info** | Handled by licensed payment gateway (ClickPesa / Selcom) — MloHub stores transaction reference & masked phone, never card/PINs | Yes (ClickPesa / Selcom) | Payment processing & receipts | Required for mobile money | Yes | Financial ledger retained per Tanzania tax law (7 years); PII anonymised on deletion |
| **Photos** | Yes (Partner menu/store photos; customer/driver support & unverified handoff evidence) | No (stored in Supabase Storage) | App functionality, fraud prevention | Optional (unless submitting unverified handoff or dispute) | Yes | Yes |
| **App activity & Analytics** | Yes (session & funnel events, user-toggleable in Privacy Settings) | No | Analytics, product improvement | Optional (opt-out toggle) | Yes | Yes (hashed with rotating/secret pepper; unlinked on deletion) |
| **Crash logs** | Yes (Sentry, PII-scrubbed) | Yes (Sentry) | App stability & diagnostics | Required for stability | Yes | Yes (no PII sent) |
| **Device IDs** | Yes (Expo push token & app-scoped device fingerprint) | Yes (Expo / FCM for push delivery) | Push notifications & fraud prevention | Optional (push permission) | Yes | Yes (revoked on sign-out & deletion) |
