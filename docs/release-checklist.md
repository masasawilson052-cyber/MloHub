# MloHub Production Release Checklist (Pre-Flight Checks)

Run these read-only verification queries against production **before** applying migrations in a release window (see also [production-release.md](./production-release.md)).

## P4-1: Restaurant Running Ledger Balance & Settlement v2

### 1. Duplicate Settlement Period Check (Required before `idx_merchant_settlements_period_unique`)

Must return **0 rows** before applying `20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql`:

```sql
SELECT restaurant_id, period_start, period_end, count(*)
FROM public.merchant_settlements
WHERE status <> 'CANCELLED'
GROUP BY 1, 2, 3
HAVING count(*) > 1;
```

If any duplicate rows exist, inspect and resolve them explicitly before applying the migration — never delete paid or settled rows automatically.

### 2. Opening Balance Dry-Run (Required before enabling Settlement v2)

After applying `20261214000003` and `20261214000004`, run the read-only dry-run and review every restaurant gap with finance before applying:

```sql
SELECT public.compute_opening_balances_secure(p_dry_run := TRUE);
```

Only after finance sign-off (and resolving every restaurant with `needs_review_orders > 0`), run `compute_opening_balances_secure(p_dry_run := FALSE, p_restaurant_ids := ARRAY['<id1>', ...])` explicitly per approved restaurant as an AAL2-authenticated admin, and switch `platform_financial_settings.settlement_engine` from `'V1'` to `'V2'` via the two-admin maker-checker RPCs (`request_settlement_engine_switch_secure` + `approve_settlement_engine_switch_secure`).

## P5-1: Admin Role Promotion Pre-Flight (`ADMIN` -> `SUPER_ADMIN`)

Before applying `20261215000006_p5_1_permissions_catalogue_and_staff_rpcs.sql` on production, run this read-only query to review **exactly which accounts** will be promoted from `ADMIN` to `SUPER_ADMIN`:

```sql
SELECT id, email, full_name, role, roles, status, created_at
FROM public.profiles
WHERE role = 'ADMIN'::public.user_role_enum
   OR 'ADMIN'::public.user_role_enum = ANY(roles)
   OR account_type = 'ADMIN'
ORDER BY created_at ASC;
```

Confirm every listed account is an authorized MloHub super-administrator before running `supabase db push`.

## Production Migration History Baseline Note

Production (`rrebkpeumvqffuwtqvje`) currently has **no `supabase_migrations.schema_migrations` table** (it was provisioned without CLI migration tracking). Before applying any migrations to production:
1. Take a read-only schema comparison dump (`supabase db dump --project-ref rrebkpeumvqffuwtqvje --schema public`).
2. Diff production's live schema against the repo's migration history and establish/baseline `supabase_migrations.schema_migrations` (marking already-present objects via `supabase migration repair --status applied` or equivalent) before running `supabase db push`.
