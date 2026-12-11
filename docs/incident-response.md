# MloHub Security Incident & Personal Data Breach Response Runbook

> **Status**: Operational runbook — legal notification templates and PDPC contact details to be reviewed with a Tanzanian advocate prior to public launch.

## 1. Purpose & Legal Context (Tanzania PDPA 2022 / PDPC)
Under the **Personal Data Protection Act, 2022 (Tanzania)** and enforcement by the **Personal Data Protection Commission (PDPC)** (actively enforced since 9 April 2026, with penalties up to TZS 5 billion), MloHub must:
1. Maintain active PDPC Data Controller registration before collecting personal data (operator responsibility).
2. Hold a PDPC cross-border data transfer permit where personal data is hosted or processed outside Tanzania (operator responsibility).
3. Detect, contain, investigate, and report personal data breaches to the PDPC **without undue delay** (target: within 72 hours of confirming a breach likely to affect data subjects' rights), and notify affected individuals where high risk exists.

---

## 2. Roles & Decision Authority
| Role | Primary Responsibility | Decision Authority |
|---|---|---|
| **Incident Commander (Founder / Lead Engineer)** | Coordinates containment, evidence preservation, and root-cause remediation | May activate platform emergency switches (`ORDERS_PAUSED`, `MAINTENANCE_MODE`), rotate keys, revoke sessions |
| **Data Protection Officer (DPO) / Legal Lead** | Assesses PDPA impact, drafts PDPC notification & affected-user notices | Decides PDPC notification filing & user communication wording (with advocate sign-off) |
| **Operations / Support Lead** | Communicates with affected restaurants and customers via approved bilingual script | Sends only DPO-approved notices |

---

## 3. First 60 Minutes Checklist

### Minutes 0–15: Confirm & Contain (Do NOT Destroy Evidence)
1. **Verify the signal**: Check Admin **System Health**, `audit_logs`, `client_error_events`, Supabase Auth logs, and Edge Function logs.
2. **Preserve logs first**: Export relevant `audit_logs`, Edge Function logs, and DB query logs to an isolated offline folder before rotating or purging anything.
3. **Stop active exfiltration or abuse**:
   - If payment/order flow is compromised: flip `ORDERS_PAUSED` or `MAINTENANCE_MODE` via Admin Switches (AAL2 required).
   - If an admin or merchant account is compromised: revoke sessions in Supabase Auth (`auth.admin.signOut`), disable the profile (`is_active = false`), and enforce MFA re-enrollment.
   - If a secret/key leaked (`SUPABASE_SERVICE_ROLE_KEY`, Selcom keys, `VAPID_PRIVATE_KEY`, AI key): rotate immediately in Supabase Secrets and provider dashboard.
   - If a storage bucket or RLS policy is misconfigured: apply emergency migration revoking public read/write immediately.

### Minutes 15–40: Scope & Impact Assessment
Determine and record in the incident log:
- **Start / detection timestamps** (in EAT `Africa/Dar_es_Salaam` and UTC).
- **Affected data categories**: names, phone numbers, delivery addresses, verification documents (TIN/licences), store evidence, payment metadata (note: MloHub never stores mobile-money PINs or card CVVs).
- **Estimated count** of affected customers, restaurants, and admins.
- **Root cause** (e.g., credential compromise, leaked token, misconfigured bucket, third-party provider).

### Minutes 40–60: Escalate & Prepare PDPC / User Notices
1. Notify the **Data Protection Officer / Founder** and external **Tanzanian advocate** if any personal data was accessed, altered, or exposed without authorization.
2. Open a formal breach ticket containing: timeline, scope, containment steps taken, and planned permanent fix.
3. If active harm is ongoing (e.g., phishing/impersonation of payout numbers), warn affected restaurant owners immediately in Swahili and English via in-app banner + push/SMS.

---

## 4. PDPC Notification Step (Without Undue Delay)
When a personal data breach is confirmed:
1. **Report to PDPC** via the official PDPC breach reporting channel without undue delay (aim within **72 hours** of confirmation). Include:
   - Nature of the personal data breach, categories, and approximate number of affected data subjects and records.
   - Name and contact details of MloHub's Data Protection Officer / point of contact.
   - Likely consequences of the breach.
   - Measures taken or proposed to address the breach and mitigate adverse effects.
2. **Notify affected users** (customers / restaurant owners) in plain **Swahili and English** if the breach poses high risk to them (e.g., exposed ID/licence documents or phone/address combinations), advising concrete protective steps (e.g., ignore unsolicited mobile-money PIN prompts).
3. **Post-incident review (within 7 days)**: Add a regression test to `scripts/test-rls-matrix.ts` or `scripts/test-secrets-scan.ts` so the same failure mode can never recur.
