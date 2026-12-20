# Backup, PITR & Recovery Plan (MloHub Production)

## 1. Backup Policy & Targets
- **Point-in-Time Recovery (PITR):** **7 days** enabled on Supabase **Small** compute (or larger).
- **Daily Backups:** Automated daily snapshots retained alongside 7-day WAL PITR.
- **RPO (Recovery Point Objective):** **<= 2 minutes** (WAL archived continuously via PITR).
- **RTO (Recovery Time Objective):** **<= 2 hours** (restore into new/target Supabase project + `verify-production.mjs` + DNS/hosting cutover).

## 2. Restore Drill Procedure
1. Note the target timestamp `T - 30 minutes` (UTC).
2. In Supabase Dashboard > Database > Backups > Point in Time Recovery, restore **staging** (`kjyclojgzeepxksjyzuq`) at `T - 30m` into a **new temporary restore project**.
3. Wait for the restored database to reach `ACTIVE_HEALTHY` and copy its connection string (`RESTORE_DB_URL`).
4. Run `node scripts/verify-production.mjs "$RESTORE_DB_URL" --allow-sandbox-env` against the restored database to verify all migrations, RLS policies, cron definitions, and platform settings.
5. Record start time, restore ready time, verification time, and total RTO below; delete the temporary restore project afterwards.

## 3. Restore Drill Log
| Date (EAT) | Source Project | Target Restore Time | Restore Duration | `verify-production` Result | Total Elapsed (RTO) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Pending (requires Supabase Dashboard PITR restore) | `mlohub-staging` (`kjyclojgzeepxksjyzuq`) | `T - 30m` | _TBD_ | _TBD_ | _TBD_ | Execute after P10-1 merge on Small compute with PITR enabled |
