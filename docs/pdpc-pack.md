# MloHub PDPC Compliance Pack (Tanzania PDPA 2022)

**Data Controller:** MloHub Tanzania  
**Data Protection Officer (DPO):** `[DPO_NAME_PLACEHOLDER]` (`dpo@mlohub.co.tz`)  
**Last Updated:** 2026-12-20

---

## 1. Records of Processing Activities (ROPA)

| Activity | Data Subjects | Categories of Data | Legal Basis | Retention |
|---|---|---|---|---|
| Account & Auth | Customers, Staff, Owners | Name, phone, email, OTP logs | Contract / Legal obligation | Active account; OTP logs deleted after 30 days |
| Order Fulfilment | Customers, Delivery | Delivery address, coordinates, items, order history | Contract | Active; cancelled guest orders anonymised after 2 years |
| Payments & Payouts | Customers, Restaurants | Mobile money masked phone, provider refs, TZS amounts, payout destination (no card PAN/CVV) | Contract / Tax law | 7 years (Tanzania tax & commercial law) |
| Legal & Marketing Consents | Customers, Owners | Document kind/version, acceptance timestamp, ip_hash, marketing opt-in/out | Consent / Legal obligation | Life of account + audit window |
| Product Analytics | App Users | Pseudonymised `user_hash`, `device_hash`, `ip_hash`, event props | Consent (toggleable) | Raw events purged after 13 months |
| Crash & Error Monitoring | App Users | Stack traces, app version, scrubbed metadata (PII scrubbed) | Legitimate interest | 90 days in Sentry |

---

## 2. Sub-Processors & Hosting Countries

| Processor | Purpose | Country / Region | Safeguards |
|---|---|---|---|
| **Supabase** | Primary PostgreSQL DB, Auth, Storage, Edge Functions | EU / AWS (`eu-west` / `af-south` depending on project region) | Encryption at rest & TLS, RLS, DPA |
| **Sentry** | Crash reporting & SLO monitoring (PII scrubbed client-side) | United States / EU | `scrubPii()` before send, `sendDefaultPii: false`, DPA |
| **Expo (EAS)** | Mobile builds, OTA updates, Expo Push relay | United States | TLS, minimal device push tokens |
| **SMS Gateway (Beem / NextSMS)** | Transactional OTP & order escalation SMS | Tanzania | TLS, masked logging |
| **Payment Providers (Selcom / ClickPesa)** | Mobile money collections & merchant payouts | Tanzania | Signed webhooks, IP allowlist, TLS |
| **TRA VFD Supplier** | Fiscal receipts for MloHub platform fees | Tanzania | Server-side API key, TLS |

---

## 3. Cross-Border Transfer Permit Status

- **Status:** `PENDING_PDPC_FILING` — Submit PDPC Data Controller/Processor registration and cross-border transfer permit application for Supabase, Sentry, and Expo prior to public production launch.
- **Technical Controls Already Enforced:** Analytics hashes (`user_hash`, `ip_hash`) use Vault pepper; Sentry has `sendDefaultPii: false` + `scrubPii()`; `export_my_data_secure` and `delete_my_account_secure` are live in-app.

---

## 4. Data Breach Runbook

1. **Detect & Contain (0–1 hour):** Revoke compromised keys/tokens (`supabase secrets`, Vault), isolate affected edge function or database role, preserve audit logs.
2. **Assess Scope (1–6 hours):** Identify affected tables, number of data subjects, and whether unmasked PII or financial data was exposed.
3. **Notify PDPC Promptly:** DPO (`[DPO_NAME_PLACEHOLDER]`) notifies the Personal Data Protection Commission (PDPC) promptly in accordance with PDPA 2022 timelines, including nature of breach, categories affected, and containment steps.
4. **Notify Affected Users:** Send bilingual (EN/SW) notice via SMS/email/in-app if high risk to rights and freedoms exists, with protective steps.
5. **Post-Incident Review:** Document root cause, update controls, and record evidence in `audit_logs` / incident log.
