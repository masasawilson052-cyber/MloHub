# MloHub Payouts & Refunds Operations Guide

## 1. Payout Modes (`MANUAL` vs `API`)
- `platform_financial_settings.payout_mode` defaults to **`MANUAL`** while the Selcom disbursement API contract is unverified.
- Switching between `MANUAL` and `API` requires **two different admins with AAL2** (`request_payout_mode_switch_secure` -> `approve_payout_mode_switch_secure`), with a mandatory audit reason.
- Switching to **`API`** is refused on the server unless `selcom_payout_contract_verified = TRUE`.
- Daily payout limits (`max_daily_payout_tzs`, default TZS 10,000,000) count **both manual batches and API payouts together** in Africa/Dar_es_Salaam daily windows.

## 2. Two-Admin Manual Payout Workflow (Works with 2 Admins)
MloHub operates with two finance admins (**Admin 1** and **Admin 2**). Every step enforces maker-checker separation without requiring a third admin:
1. **Prepare batch (Admin 1)**: Select approved merchant settlements and/or approved customer refunds from the **Money Out** queue and call `create_manual_payout_batch_secure`.
   - Refuses any merchant destination that is not name-verified (`PROVIDER_LOOKUP`, `MICRO_TRANSFER`, `ADMIN_CALL`, or `LEGACY_REVIEW` for pre-existing verified destinations).
   - Refuses any merchant destination inside its **48-hour hold** after creation or change.
   - Refuses while `payouts_paused_for_reconciliation = TRUE`.
2. **Approve batch (Admin 2)**: Different admin with AAL2 calls `approve_manual_payout_batch_secure`.
3. **Export CSV (Admin 1 or Admin 2, AAL2)**: Calls Edge Function `export-payout-batch-csv`.
   - Decrypts merchant account numbers **only in server memory** via Vault (`_export_manual_payout_batch_rows_internal`, `service_role`-only).
   - Never writes the CSV to storage and never logs account numbers.
   - Escapes spreadsheet formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with a leading `'`.
   - Logs an `EXPORT_MANUAL_PAYOUT_BATCH_CSV` audit row (who, when, batch, row count, total).
4. **Pay externally & record reference + proof (Admin 1)**: Upload screenshot or bank/Selcom statement PDF (max 5 MB, PDF/JPG/PNG) to the private **`payout-proofs`** bucket, then call `record_manual_payout_reference_secure(batch_item_id, provider_reference, proof_storage_path)`.
5. **Confirm (Admin 2)**: Different admin confirms via `confirm_manual_payout_item_secure`.
   - **Merchant payouts** delegate directly to canonical `finalize_merchant_payout_rpc` (posts `SETTLEMENT_PAYOUT`, marks `merchant_payouts = 'SUCCESS'` and `merchant_settlements = 'PAID'`, notifies restaurant owner).
   - **Customer refunds** delegate directly to canonical `finalize_refund_provider_result` (posts `REFUND_REVERSAL`, marks `refund_requests = 'REFUNDED'`, notifies customer).
   - **Double-confirm** is idempotent and posts zero duplicate ledger entries.
6. **Failed external transfer**: Call `mark_manual_payout_item_failed_secure(batch_item_id, reason)`. Cancels the unconfirmed item, returns the settlement/refund to the queue, posts nothing to the ledger. Already-confirmed items can **never** be edited or failed; any correction requires a two-admin ledger adjustment.

## 3. Bulk Payment CSV Export Format (Assumption — Pending Selcom Confirmation)
> **ASSUMPTION**: The column layout below is our standard working format for Selcom bulk disbursement / Tanzanian bank bulk upload. **Confirm the exact column names and ordering with Selcom before live bulk upload** and update `supabase/functions/export-payout-batch-csv/index.ts` if Selcom requires different headers.

| Column | Example | Notes |
| --- | --- | --- |
| `reference` | `MPB-20261214-A1B2C3-1a2b3c4d` | Unique MloHub item reference for reconciliation |
| `item_type` | `MERCHANT_PAYOUT` or `CUSTOMER_REFUND` | Distinguishes restaurant payout vs customer refund |
| `recipient_name` | `Mama Amina Lishe` | Verified account holder name (CSV-injection escaped) |
| `provider` | `MPESA`, `TIGO_PESA`, `AIRTEL_MONEY`, `CRDB` | Target mobile money network or bank |
| `account_number` | `+255712345678` or bank account | Decrypted in memory only at download time |
| `amount_tzs` | `45000` | Integer TZS, no decimals |
| `currency` | `TZS` | Always `TZS` |

## 4. Payout Destination Safety
- **Owner authentication**: Adding or changing a payout destination requires a **fresh sign-in within the last 10 minutes** AND a **fresh OTP** (SMS when SMS is active, or email fallback) — works for phone-only owners without passwords.
- **48-hour hold**: Enforced by database trigger `trg_enforce_payout_destination_48h_hold` on every insert or change of destination details.
- **Owner alert**: Restaurant owners receive push + in-app + SMS alerts when a destination is added or changed.
- **Name verification**: New/changed destinations require admin verification (`PROVIDER_LOOKUP`, `MICRO_TRANSFER`, or `ADMIN_CALL`) before first payout. Pre-existing verified destinations are marked `LEGACY_REVIEW`.

## 5. Statement CSV Reconciliation
Upload a Selcom or bank statement CSV with columns `reference`, `amount_tzs`, and `status` via `import_payout_reconciliation_csv_secure`:
- **Matched**: Reference matches a MloHub payout/refund and `amount_tzs` matches -> `MATCHED`.
- **Unrelated line**: Reference does **not** match MloHub batch/payout/refund reference patterns (`MPB-`, `PAY-`, `REF-`, `SELCOM-`) and is not in our payout/refund records (e.g., bank monthly fees or unrelated transfers) -> recorded as `IGNORED_UNRELATED` and **never pauses payouts**.
- **Mismatch on MloHub reference**: Amount mismatch (`AMOUNT_MISMATCH`) or missing internal record for a MloHub reference (`MISSING_INTERNAL`) -> sets `platform_financial_settings.payouts_paused_for_reconciliation = TRUE`, blocking new payout batches until an admin investigates and calls `admin_unpause_payouts_after_reconciliation_secure(reason)`.
